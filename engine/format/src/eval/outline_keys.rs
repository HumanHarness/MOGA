//! A keyframed outline: `<Path d={[{ at, value: "M…" }, …]}>`, as After Effects animates a path by its vertices.
//! Between two keys each anchor and each handle moves in a straight line from where it is in one key to where it is in
//! the next, as far as the arriving key's ease has gone, so a spring overshoots the outline as it overshoots a number.
//!
//! Every key is lifted to cubic segments first (a line is a cubic with handles on it, a quadratic is raised), so a
//! corner in one key may become a curve in the next. What must match is the structure: the same subpaths, each with
//! the same number of segments, open or closed alike. Outlines that differ in it are `<Morph>`'s work, which
//! resamples them; the compiler says so ([`structure`]).

use std::sync::Arc;

use kurbo::{BezPath, PathEl, Point};

use super::expr::ease;
use super::keys::Ease;

/// One key of an outline.
#[derive(Debug, Clone)]
pub struct OutlineKey {
    pub at: f64,
    /// the outline as written, drawn as it is when the time is exactly on the key
    pub path: Arc<BezPath>,
    /// its cache key (a hash of the text)
    pub key: u64,
    /// the same outline as cubic segments only, what the blend moves
    pub cubic: Arc<Vec<PathEl>>,
    /// how the outline travels the stretch that arrives at this key
    pub ease: Ease,
    /// the path data as written, for the summary
    pub raw: String,
}

/// `path` as cubic segments only: a line `a → b` becomes a cubic with its handles a third of the way along, a
/// quadratic is raised to the cubic of the same curve. Move and close stay.
pub fn lift(path: &BezPath) -> Vec<PathEl> {
    let mut out = Vec::with_capacity(path.elements().len());
    let mut at = Point::ZERO;
    for el in path.elements() {
        match *el {
            PathEl::MoveTo(p) => {
                out.push(PathEl::MoveTo(p));
                at = p;
            }
            PathEl::LineTo(p) => {
                out.push(PathEl::CurveTo(
                    at.lerp(p, 1.0 / 3.0),
                    at.lerp(p, 2.0 / 3.0),
                    p,
                ));
                at = p;
            }
            PathEl::QuadTo(q, p) => {
                out.push(PathEl::CurveTo(
                    at.lerp(q, 2.0 / 3.0),
                    p.lerp(q, 2.0 / 3.0),
                    p,
                ));
                at = p;
            }
            PathEl::CurveTo(a, b, p) => {
                out.push(PathEl::CurveTo(a, b, p));
                at = p;
            }
            PathEl::ClosePath => out.push(PathEl::ClosePath),
        }
    }
    out
}

/// The shape of a lifted outline: each subpath's number of segments, negative when it is closed.
pub fn structure(cubic: &[PathEl]) -> Vec<i64> {
    let mut out: Vec<i64> = vec![];
    for el in cubic {
        match el {
            PathEl::MoveTo(_) => out.push(0),
            PathEl::ClosePath => {
                if let Some(n) = out.last_mut() {
                    *n = -*n - 1;
                }
            }
            _ => {
                if out.is_empty() {
                    out.push(0);
                }
                if let Some(n) = out.last_mut() {
                    *n += 1;
                }
            }
        }
    }
    out
}

/// How a structure reads in a message, in anchors as a person counts them (a subpath's start and each segment's
/// end): `3 anchors, closed` for `M L L Z`, or each subpath's when there are several.
pub fn describe(s: &[i64]) -> String {
    let one = |n: i64| {
        if n < 0 {
            format!("{} anchors, closed", -n)
        } else {
            format!("{} anchors, open", n + 1)
        }
    };
    match s {
        [n] => one(*n),
        _ => format!(
            "{} subpaths ({})",
            s.len(),
            s.iter().map(|n| one(*n)).collect::<Vec<_>>().join("; ")
        ),
    }
}

/// Where between its keys the outline is at `t`: `(i, u)` is `u` of the way from key `i` to key `i + 1` (u may pass 1
/// or fall under 0 on a spring or a bezier that overshoots); `(i, 0)` alone is exactly key `i`.
pub fn at(keys: &[OutlineKey], t: f64) -> (usize, f64) {
    match keys.iter().rposition(|k| k.at <= t) {
        None => (0, 0.0),
        Some(i) if i + 1 >= keys.len() => (i, 0.0),
        Some(i) => {
            let (a, b) = (&keys[i], &keys[i + 1]);
            let s = (t - a.at) / (b.at - a.at).max(1e-9);
            // a cubic bezier ease without handles here (`bezier`) is refused when compiling
            (i, ease(&b.ease, s).unwrap_or(s))
        }
    }
}

/// The outline `u` of the way from `a` to `b`, both lifted and of one structure.
pub fn blend(a: &[PathEl], b: &[PathEl], u: f64) -> BezPath {
    let p = |x: Point, y: Point| x.lerp(y, u);
    let mut out = BezPath::new();
    for (x, y) in a.iter().zip(b) {
        match (*x, *y) {
            (PathEl::MoveTo(x), PathEl::MoveTo(y)) => out.move_to(p(x, y)),
            (PathEl::CurveTo(x1, x2, x3), PathEl::CurveTo(y1, y2, y3)) => {
                out.curve_to(p(x1, y1), p(x2, y2), p(x3, y3))
            }
            (PathEl::ClosePath, PathEl::ClosePath) => out.close_path(),
            // structures are checked to match when the keys are read
            _ => unreachable!("outline keys of different structures"),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key(at: f64, d: &str, ease: Ease) -> OutlineKey {
        let path = BezPath::from_svg(d).unwrap();
        OutlineKey {
            at,
            cubic: Arc::new(lift(&path)),
            path: Arc::new(path),
            key: 0,
            ease,
            raw: d.into(),
        }
    }

    #[test]
    fn lines_and_curves_lift_to_one_structure() {
        let corner = BezPath::from_svg("M0 0 L100 0 L100 100 Z").unwrap();
        let round = BezPath::from_svg("M0 0 C50 -20 80 -20 100 0 Q120 50 100 100 Z").unwrap();
        assert_eq!(structure(&lift(&corner)), vec![-3]);
        assert_eq!(structure(&lift(&corner)), structure(&lift(&round)));
        let open = BezPath::from_svg("M0 0 L10 0 M20 0 L30 0 L40 0").unwrap();
        assert_eq!(structure(&lift(&open)), vec![1, 2]);
        assert_eq!(describe(&structure(&lift(&corner))), "3 anchors, closed");
        assert_eq!(
            describe(&[1, 2]),
            "2 subpaths (2 anchors, open; 3 anchors, open)"
        );
    }

    #[test]
    fn a_lifted_line_and_quadratic_draw_the_same_curve() {
        let q = BezPath::from_svg("M0 0 Q50 100 100 0").unwrap();
        let PathEl::CurveTo(a, b, c) = lift(&q)[1] else {
            panic!()
        };
        let cubic = kurbo::CubicBez::new(Point::ZERO, a, b, c);
        let quad =
            kurbo::QuadBez::new(Point::ZERO, Point::new(50.0, 100.0), Point::new(100.0, 0.0));
        use kurbo::ParamCurve;
        for s in [0.1, 0.5, 0.9] {
            assert!((cubic.eval(s) - quad.eval(s)).hypot() < 1e-9);
        }
    }

    #[test]
    fn halfway_each_anchor_is_halfway() {
        let keys = [
            key(0.0, "M0 0 L100 0", Ease::Linear),
            key(2.0, "M0 100 L200 100", Ease::Linear),
        ];
        let (i, u) = at(&keys, 1.0);
        assert_eq!((i, u), (0, 0.5));
        let mid = blend(&keys[0].cubic, &keys[1].cubic, u);
        let els = mid.elements();
        assert_eq!(els[0], PathEl::MoveTo(Point::new(0.0, 50.0)));
        let PathEl::CurveTo(_, _, end) = els[1] else {
            panic!()
        };
        assert_eq!(end, Point::new(150.0, 50.0));
    }

    #[test]
    fn held_before_the_first_key_and_after_the_last() {
        let keys = [
            key(1.0, "M0 0 L1 0", Ease::Linear),
            key(2.0, "M0 0 L2 0", Ease::Linear),
        ];
        assert_eq!(at(&keys, 0.0), (0, 0.0));
        assert_eq!(at(&keys, 5.0), (1, 0.0));
    }

    #[test]
    fn a_hold_jumps_at_its_key() {
        let keys = [
            key(0.0, "M0 0 L1 0", Ease::Linear),
            key(2.0, "M0 0 L2 0", Ease::Hold),
        ];
        assert_eq!(at(&keys, 1.99).1, 0.0);
        assert_eq!(at(&keys, 2.0), (1, 0.0));
    }
}
