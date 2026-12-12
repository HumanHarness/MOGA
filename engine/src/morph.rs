//! One outline turning into another, for any outlines: each is cut into the same number of contours of the same
//! number of points, matched up once, and every frame only blends points.
//!
//! Matching: contours pair by size (largest with largest); a shape with fewer contours grows the missing ones from a
//! point at the centre of the contour they become. Each contour is resampled by length into `POINTS` points, turned
//! to run the same way as its partner, and its first point chosen to make the points travel least.

use std::sync::Arc;

use kurbo::{Affine, BezPath, Point};

/// points per contour
pub const POINTS: usize = 128;
const FLAT: f64 = 0.05;

/// Shapes ready to blend: for each shape, its contours, each `POINTS` points long and matched with the same contour
/// of every other shape. Built once for a set of shapes and kept.
#[derive(Debug)]
pub struct Prepared {
    shapes: Vec<Vec<Vec<Point>>>,
    /// the shapes themselves, shown as they are at whole-number progress
    exact: Vec<Arc<BezPath>>,
}

impl Prepared {
    pub fn new(paths: &[BezPath]) -> Self {
        let mut shapes: Vec<Vec<Vec<Point>>> = paths
            .iter()
            .map(|p| {
                let mut cs: Vec<(f64, Vec<Point>)> = polygons(p)
                    .into_iter()
                    .map(|c| (area(&c), resample(&c, POINTS)))
                    .collect();
                cs.sort_by(|a, b| b.0.abs().total_cmp(&a.0.abs()));
                cs.into_iter().map(|(_, c)| c).collect()
            })
            .collect();
        let most = shapes.iter().map(Vec::len).max().unwrap_or(0);
        // a missing contour is a point where its partner (the nearest shape that has one) sits
        for j in 0..most {
            for k in 0..shapes.len() {
                if shapes[k].len() > j {
                    continue;
                }
                let near = (1..shapes.len())
                    .flat_map(|d| [k.checked_sub(d), Some(k + d)])
                    .flatten()
                    .find(|&n| n < shapes.len() && shapes[n].len() > j);
                let at = near.map_or(Point::ZERO, |n| centre(&shapes[n][j]));
                shapes[k].push(vec![at; POINTS]);
            }
        }
        // each shape's contours turned and started to follow the shape before it
        for k in 1..shapes.len() {
            for j in 0..most {
                let (before, after) = shapes.split_at_mut(k);
                align(&before[k - 1][j], &mut after[0][j]);
            }
        }
        Self {
            shapes,
            exact: paths.iter().cloned().map(Arc::new).collect(),
        }
    }

    /// The outline at `progress`: 0 is the first shape, 1 the second, n − 1 the last. Past either end it carries
    /// on the way it was going, as a spring overshoots.
    pub fn at(&self, progress: f64) -> Arc<BezPath> {
        let n = self.shapes.len();
        if n == 0 {
            return Arc::default();
        }
        if n == 1 {
            return self.exact[0].clone();
        }
        let k = (progress.floor().max(0.0) as usize).min(n - 2);
        let f = progress - k as f64;
        if f == 0.0 {
            return self.exact[k].clone();
        }
        if f == 1.0 {
            return self.exact[k + 1].clone();
        }
        let mut out = BezPath::new();
        for (a, b) in self.shapes[k].iter().zip(&self.shapes[k + 1]) {
            for (i, (p, q)) in a.iter().zip(b).enumerate() {
                let pt = p.lerp(*q, f);
                if i == 0 {
                    out.move_to(pt)
                } else {
                    out.line_to(pt)
                }
            }
            out.close_path();
        }
        Arc::new(out)
    }
}

/// a path as closed polygons
fn polygons(path: &BezPath) -> Vec<Vec<Point>> {
    let mut out: Vec<Vec<Point>> = vec![];
    kurbo::flatten(Affine::IDENTITY * path.clone(), FLAT, |el| match el {
        kurbo::PathEl::MoveTo(p) => out.push(vec![p]),
        kurbo::PathEl::LineTo(p) => {
            if let Some(c) = out.last_mut()
                && c.last().is_none_or(|q| q.distance(p) > 1e-9)
            {
                c.push(p)
            }
        }
        _ => {}
    });
    for c in &mut out {
        if c.len() > 1 && c[0].distance(c[c.len() - 1]) <= 1e-9 {
            c.pop();
        }
    }
    out.retain(|c| c.len() >= 3);
    out
}

/// signed area (positive turns one way, negative the other)
fn area(c: &[Point]) -> f64 {
    let mut a = 0.0;
    for i in 0..c.len() {
        let (p, q) = (c[i], c[(i + 1) % c.len()]);
        a += p.x * q.y - q.x * p.y;
    }
    a / 2.0
}

fn centre(c: &[Point]) -> Point {
    let n = c.len().max(1) as f64;
    let (x, y) = c.iter().fold((0.0, 0.0), |(x, y), p| (x + p.x, y + p.y));
    Point::new(x / n, y / n)
}

/// `n` points evenly spaced along a closed polygon, from its first point
fn resample(c: &[Point], n: usize) -> Vec<Point> {
    let m = c.len();
    let lens: Vec<f64> = (0..m).map(|i| c[i].distance(c[(i + 1) % m])).collect();
    let total: f64 = lens.iter().sum();
    if total <= 0.0 {
        return vec![c[0]; n];
    }
    let mut out = Vec::with_capacity(n);
    let (mut seg, mut at) = (0, 0.0);
    for i in 0..n {
        let want = total * i as f64 / n as f64;
        while seg < m - 1 && at + lens[seg] < want {
            at += lens[seg];
            seg += 1;
        }
        let f = if lens[seg] > 0.0 {
            ((want - at) / lens[seg]).clamp(0.0, 1.0)
        } else {
            0.0
        };
        out.push(c[seg].lerp(c[(seg + 1) % m], f));
    }
    out
}

/// `b` turned to run the same way as `a`, and started where its points travel least to reach `a`'s
fn align(a: &[Point], b: &mut [Point]) {
    let n = b.len();
    if n == 0 || a.len() != n {
        return;
    }
    if area(a) * area(b) < 0.0 {
        b.reverse();
    }
    let cost = |s: usize| -> f64 {
        (0..n)
            .map(|i| (a[i] - b[(i + s) % n]).hypot2())
            .sum::<f64>()
    };
    let best = (0..n)
        .min_by(|&x, &y| cost(x).total_cmp(&cost(y)))
        .unwrap_or(0);
    b.rotate_left(best);
}

#[cfg(test)]
mod tests {
    use super::*;
    use kurbo::Shape as _;

    #[test]
    fn a_square_becomes_a_circle_and_back_exactly() {
        let square = kurbo::Rect::new(-50.0, -50.0, 50.0, 50.0).to_path(0.1);
        let circle = kurbo::Circle::new((0.0, 0.0), 50.0).to_path(0.1);
        let m = Prepared::new(&[square.clone(), circle.clone()]);
        assert_eq!(*m.at(0.0), square);
        assert_eq!(*m.at(1.0), circle);
        // the same path each time, so a resting morph draws like any other path
        assert!(Arc::ptr_eq(&m.at(1.0), &m.at(1.0)));
        // halfway lies between the two: area between the circle's (≈7854) and the square's (10000)
        let half = m.at(0.5).area().abs();
        assert!(half > 7854.0 && half < 10000.0, "{half}");
        // and its points never cross the centre (no twisting)
        let pts = polygons(&m.at(0.5));
        assert_eq!(pts.len(), 1);
        assert!(pts[0].iter().all(|p| p.to_vec2().hypot() > 40.0));
    }

    #[test]
    fn a_missing_contour_grows_from_a_point() {
        let one = kurbo::Circle::new((0.0, 0.0), 50.0).to_path(0.1);
        let mut two = one.clone();
        two.extend(kurbo::Circle::new((200.0, 0.0), 20.0).to_path(0.1));
        let m = Prepared::new(&[one, two]);
        let early = polygons(&m.at(0.1));
        // the small circle starts as a point at its own centre, 10% grown
        let small = early
            .iter()
            .find(|c| centre(c).x > 150.0)
            .expect("a second contour");
        assert!(area(small).abs() < 0.02 * std::f64::consts::PI * 400.0 + 1.0);
    }
}
