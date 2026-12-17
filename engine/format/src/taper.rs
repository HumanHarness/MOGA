//! Stroke width along a flattened contour, measured in the path's own units.
use kurbo::{Arc, BezPath, Cap, Join, ParamCurve, PathEl, Point, Stroke, Vec2};
use std::f64::consts::PI;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct End {
    pub length: f64,
    pub width: f64,
    pub ease: f64,
}

impl Default for End {
    fn default() -> Self {
        Self {
            length: 0.,
            width: 100.,
            ease: 0.,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Taper {
    pub pixels: bool,
    pub start: End,
    pub end: End,
}

impl Taper {
    pub fn active(&self) -> bool {
        [self.start, self.end]
            .iter()
            .any(|e| e.length > 0. && e.width < 100.)
    }

    /// If the ramps overlap, shorten both in proportion so they meet at full width.
    fn lengths(&self, total: f64) -> (f64, f64) {
        let (a, b) = (self.start.length, self.end.length);
        let scale = if self.pixels { 1. } else { total / 100. };
        if (a + b) * scale > total {
            // Divide before adding so even very large finite lengths keep their ratio.
            let max = a.max(b);
            let split = total * ((a / max) / (a / max + b / max));
            (split, total - split)
        } else {
            (a * scale, b * scale)
        }
    }

    pub fn outline(&self, path: &BezPath, style: &Stroke, tol: f64) -> Result<BezPath, String> {
        let mut out = BezPath::new();
        if style.width <= 0. {
            return Ok(out);
        }
        let mut points = Vec::new();
        let mut budget = crate::scene::MAX_DASH_ELEMENTS;
        let mut result = Ok(());
        kurbo::flatten(path.iter(), tol, |el| {
            if result.is_err() {
                return;
            }
            match el {
                PathEl::MoveTo(p) => {
                    result = self.contour(&mut out, &points, false, style, tol, &mut budget);
                    points.clear();
                    points.push(p);
                }
                PathEl::LineTo(p) => {
                    if points.last() != Some(&p) {
                        points.push(p);
                    }
                }
                PathEl::ClosePath if !points.is_empty() => {
                    if points.last() != points.first() {
                        points.push(points[0]);
                    }
                    result = self.contour(&mut out, &points, true, style, tol, &mut budget);
                    points.truncate(1);
                }
                _ => {}
            }
        });
        result?;
        self.contour(&mut out, &points, false, style, tol, &mut budget)?;
        Ok(out)
    }

    fn contour(
        &self,
        out: &mut BezPath,
        pts: &[Point],
        closed: bool,
        style: &Stroke,
        tol: f64,
        budget: &mut usize,
    ) -> Result<(), String> {
        if pts.len() < 2 {
            return Ok(());
        }
        let mut distances = vec![0.];
        let mut total = 0.;
        for pair in pts.windows(2) {
            total += pair[0].distance(pair[1]);
            distances.push(total);
        }
        if total <= 0. || !total.is_finite() {
            return Ok(());
        }
        let (a, b) = self.lengths(total);
        let half = style.width * 0.5;
        let radius = |s: f64| {
            let s = s.clamp(0., total);
            if s < a {
                half * self.start.factor(s / a)
            } else if total - s < b {
                half * self.end.factor((total - s) / b)
            } else {
                half
            }
        };

        // Dash a ruler the length of the contour. Each cut then carries its distance,
        // even after a gap or where the contour crosses itself.
        let mut runs = Vec::new();
        if style.dash_pattern.is_empty() {
            runs.push((0., total));
        } else {
            let mut ruler = BezPath::new();
            ruler.move_to((0., 0.));
            ruler.line_to((total, 0.));
            for seg in crate::scene::dashed(&ruler, style, budget)?.segments() {
                let (start, end) = (seg.start().x, seg.end().x);
                if end > start {
                    runs.push((start, end));
                }
            }
        }
        let seam =
            closed && runs.iter().any(|&(s, _)| s == 0.) && runs.iter().any(|&(_, e)| e == total);
        for (start, end) in runs {
            let i = distances.partition_point(|&d| d <= start).saturating_sub(1);
            let mut last = None;
            for j in i..pts.len() - 1 {
                let (s, e) = (distances[j], distances[j + 1]);
                if s >= end {
                    break;
                }
                let (p, q) = (pts[j], pts[j + 1]);
                let dir = (q - p).normalize();
                let normal = dir.turn_90();
                let point = |d| p + dir * (d - s);
                let mut from = s.max(start);
                if let Some(prev) = last {
                    join(out, p, radius(s), prev, normal, style, tol);
                } else if !seam || start > 0. {
                    cap(
                        out,
                        point(start),
                        radius(start),
                        normal,
                        style.start_cap,
                        tol,
                    );
                }
                // Split even a single line at the two shoulders. Within a ramp the
                // profile is quadratic, so the midpoint bounds the error.
                let stop = e.min(end);
                for to in [a, total - b, stop] {
                    if to <= from || to > stop {
                        continue;
                    }
                    let error =
                        ((radius(from) + radius(to)) * 0.5 - radius((from + to) * 0.5)).abs();
                    let n = (error / tol).sqrt().ceil().clamp(1., 256.) as usize;
                    let mut x = from;
                    for i in 1..=n {
                        let y = from + (to - from) * (i as f64 / n as f64);
                        let (u, v) = (normal * radius(x), normal * radius(y));
                        out.move_to(point(x) - u);
                        out.line_to(point(y) - v);
                        out.line_to(point(y) + v);
                        out.line_to(point(x) + u);
                        out.close_path();
                        x = y;
                    }
                    from = to;
                }
                if e >= end && (!seam || end < total) {
                    cap(out, point(end), radius(end), -normal, style.end_cap, tol);
                }
                last = Some(normal);
            }
        }
        if seam {
            let first = (pts[1] - pts[0]).normalize().turn_90();
            let last = (pts[0] - pts[pts.len() - 2]).normalize().turn_90();
            join(
                out,
                pts[0],
                radius(0.).min(radius(total)),
                last,
                first,
                style,
                tol,
            );
        }
        Ok(())
    }
}

impl End {
    fn factor(self, u: f64) -> f64 {
        let eased = u + self.ease / 100. * u * (1. - u);
        eased + (1. - eased) * self.width / 100.
    }
}

fn cap(out: &mut BezPath, p: Point, r: f64, n: Vec2, cap: Cap, tol: f64) {
    if r <= 0. {
        return;
    }
    match cap {
        Cap::Butt => {}
        Cap::Round => sector(out, p, r, n, PI, tol),
        Cap::Square => {
            let u = n * r;
            let q = p + u.turn_90();
            out.move_to(p + u);
            out.line_to(q + u);
            out.line_to(q - u);
            out.line_to(p - u);
            out.close_path();
        }
    }
}

// Fill just the outer wedge. A whole disc at each bend would blunt a nearby tip.
fn join(out: &mut BezPath, p: Point, r: f64, prev: Vec2, next: Vec2, style: &Stroke, tol: f64) {
    let angle = prev.cross(next).atan2(prev.dot(next));
    if angle == 0. || r <= 0. {
        return;
    }
    let (a, b) = if angle > 0. {
        (-prev, -next)
    } else {
        (next, prev)
    };
    if style.join == Join::Round {
        return sector(out, p, r, a, angle.abs(), tol);
    }
    out.move_to(p);
    out.line_to(p + a * r);
    let dot = 1. + a.dot(b);
    if style.join == Join::Miter && dot > 0. && 2. <= style.miter_limit.powi(2) * dot {
        out.line_to(p + (a + b) * (r / dot));
    }
    out.line_to(p + b * r);
    out.close_path();
}

fn sector(out: &mut BezPath, p: Point, r: f64, start: Vec2, angle: f64, tol: f64) {
    if r <= 0. || angle == 0. {
        return;
    }
    out.move_to(p);
    out.line_to(p + start * r);
    out.extend(Arc::new(p, (r, r), start.atan2(), angle, 0.).append_iter(tol));
    out.close_path();
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::Shape;

    fn round(width: f64) -> Stroke {
        Stroke::new(width)
            .with_caps(Cap::Round)
            .with_join(Join::Round)
    }

    fn tip(length: f64) -> End {
        End {
            length,
            width: 0.,
            ease: 0.,
        }
    }

    #[test]
    fn distance_on_a_nonuniform_curve_and_linear_shoulders() {
        let taper = Taper {
            start: tip(50.),
            end: tip(25.),
            pixels: false,
        };
        let path = BezPath::from_svg("M0 0 Q0 0 200 0").unwrap();
        let outline = taper.outline(&path, &round(20.), 0.01).unwrap();
        for (x, r) in [(1., 0.1), (50., 5.), (100., 10.), (140., 10.), (175., 5.)] {
            assert!(outline.contains((x, r - 0.05).into()));
            assert!(!outline.contains((x, r + 0.05).into()));
        }
        assert_eq!(outline.bounding_box().width(), 200.);
    }

    #[test]
    fn overlap_and_ease_are_relative_to_the_base_width() {
        let mut taper = Taper {
            start: tip(120.),
            end: tip(60.),
            pixels: true,
        };
        assert_eq!(taper.lengths(90.), (60., 30.));
        assert_eq!(taper.lengths(240.), (120., 60.));
        for (ease, factor) in [(-100., 0.25), (0., 0.5), (100., 0.75)] {
            taper.start.ease = ease;
            assert_eq!(taper.start.factor(0.5), factor);
            let path = BezPath::from_svg("M0 0H90").unwrap();
            let o = taper.outline(&path, &round(40.), 0.01).unwrap();
            assert!(o.contains((30., factor * 20. - 0.1).into()));
            assert!(!o.contains((30., factor * 20. + 0.1).into()));
            assert!(o.contains((60., 19.9).into()));
        }
    }

    #[test]
    fn corners_use_the_local_width_and_miter_limit() {
        let taper = Taper {
            start: tip(100.),
            ..Default::default()
        };
        let path = BezPath::from_svg("M0 0H100V100").unwrap();
        for (join, limit, reaches_corner) in [
            (Join::Miter, 4., true),
            (Join::Miter, 1., false),
            (Join::Bevel, 4., false),
            (Join::Round, 4., false),
        ] {
            let style = round(20.).with_join(join).with_miter_limit(limit);
            let outline = taper.outline(&path, &style, 0.01).unwrap();
            assert_eq!(outline.contains((104., -4.).into()), reaches_corner);
            assert!(!outline.contains((106., -6.).into()));
            assert!(outline.contains((101., -1.).into()));
        }
    }

    #[test]
    fn closed_seam_repeated_points_and_empty_contours() {
        let taper = Taper {
            start: tip(25.),
            end: tip(25.),
            pixels: false,
        };
        let path = BezPath::from_svg("M0 0L0 0ZM10 10H110V110H10ZM200 0H200").unwrap();
        let o = taper.outline(&path, &round(20.), 0.01).unwrap();
        assert!(o.contains((60., 6.).into()));
        assert!(o.contains((6., 60.).into()));
        assert!(!o.contains((6., 6.).into()));
        assert!(o.contains((116., 4.).into()));
        assert_eq!(o.bounding_box().x1, 120.);
    }
}
