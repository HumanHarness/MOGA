//! Trim geometry before stroking it. Dashes, caps and taper follow the resulting direction.
use kurbo::{BezPath, ParamCurve, ParamCurveArclen, PathEl, PathSeg, Shape};

const ACC: f64 = 1e-3;

/// The part of a path from start to end, as fractions of its length.
pub fn trim(path: &BezPath, start: f64, end: f64) -> BezPath {
    trim_by(path, start, end, 0.0, false, false)
}

/// Up to two directed intervals, in traversal order. Apply the offset after deciding
/// direction so crossing the seam never turns a short trim into its complement.
pub(super) fn intervals(start: f64, end: f64, offset: f64) -> impl Iterator<Item = (f64, f64)> {
    let (a, b) = (start.clamp(0., 1.), end.clamp(0., 1.));
    let shift = offset.rem_euclid(1.);
    let mut spans = [(a, b), (0., 0.)];
    if shift != 0. && (b - a).abs() < 1. {
        let lo = (a.min(b) + shift).rem_euclid(1.);
        let hi = lo + (b - a).abs();
        spans = match (a > b, hi > 1.) {
            (false, false) => [(lo, hi), (0., 0.)],
            (true, false) => [(hi, lo), (0., 0.)],
            (false, true) => [(lo, 1.), (0., hi - 1.)],
            (true, true) => [(hi - 1., 0.), (1., lo)],
        };
    }
    spans.into_iter().filter(|(a, b)| a != b)
}

pub(super) fn trim_by(
    path: &BezPath,
    start: f64,
    end: f64,
    offset: f64,
    each: bool,
    parameter: bool,
) -> BezPath {
    if each {
        return path
            .subpaths()
            .flat_map(|sub| {
                trim_by(
                    &BezPath::from_vec(sub.to_vec()),
                    start,
                    end,
                    offset,
                    false,
                    parameter,
                )
            })
            .collect();
    }
    let mut out = BezPath::new();
    for (a, b) in intervals(start, end, offset) {
        if a == 0. && b == 1. {
            return path.clone();
        }
        cut(path, a, b, parameter, &mut out);
    }
    out
}

fn cut(path: &BezPath, start: f64, end: f64, parameter: bool, out: &mut BezPath) {
    // Keep contour boundaries even when two adjacent contours touch. A closing
    // line, when present, is a segment too.
    let mut total = 0.;
    let mut segments = Vec::new();
    for (i, sub) in path.subpaths().enumerate() {
        let closed = matches!(sub.last(), Some(PathEl::ClosePath));
        for seg in sub.path_segments(0.) {
            let len = if parameter { 1. } else { seg.arclen(ACC) };
            if len > 0. {
                segments.push((i, closed, seg, total, len));
                total += len;
            }
        }
    }
    let (lo, hi) = (start.min(end) * total, start.max(end) * total);
    let reverse = start > end;
    if reverse {
        segments.reverse();
    }
    let mut previous = None;
    let mut close = false;
    for (i, closed, seg, at, len) in segments {
        if at + len <= lo || at >= hi {
            continue;
        }
        let local = |s: f64| {
            if s <= at {
                0.
            } else if s >= at + len {
                1.
            } else if parameter {
                s - at
            } else {
                seg.inv_arclen(s - at, ACC)
            }
        };
        let piece = seg.subsegment(local(lo)..local(hi));
        let piece = if reverse { piece.reverse() } else { piece };
        if previous != Some(i) {
            if close {
                out.close_path();
            }
            out.move_to(piece.start());
            previous = Some(i);
            close = closed && start == 1. && end == 0.;
        }
        match piece {
            PathSeg::Line(l) => out.line_to(l.p1),
            PathSeg::Quad(q) => out.quad_to(q.p1, q.p2),
            PathSeg::Cubic(c) => out.curve_to(c.p1, c.p2, c.p3),
        }
    }
    if close {
        out.close_path();
    }
}
