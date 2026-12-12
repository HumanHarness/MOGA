//! A position moving along a path: 2D keys whose spatial path (the curve through the points, with tangents) is kept
//! apart from their timing (how fast the point travels along it), as After Effects keeps a motion path and its speed
//! graph. The timing is the 1D key model of [`super::keys`] over the fraction of each segment's arc length, so a
//! segment eases, springs or holds exactly as a number does, and its temporal handles are `[seconds, fraction]`.

use kurbo::{CubicBez, ParamCurve, ParamCurveArclen, ParamCurveDeriv, Point};

use super::keys::{Ease, Handle, HandleMode, Key, sample};

/// A position key.
#[derive(Debug, Clone, PartialEq)]
pub struct PathKey {
    pub at: f64,
    pub value: [f64; 2],
    /// how the point travels the segment that arrives at this key
    pub ease: Ease,
    /// temporal handles, as a number key's, over the fraction 0–1 of the segment
    pub mode: HandleMode,
    pub input: Handle,
    pub out: Handle,
    /// spatial tangents, in px from the key; `None` is automatic (a smooth curve through the points)
    pub path_in: Option<[f64; 2]>,
    pub path_out: Option<[f64; 2]>,
}

impl PathKey {
    pub fn new(at: f64, value: [f64; 2], ease: Ease) -> PathKey {
        PathKey {
            at,
            value,
            ease,
            mode: HandleMode::Auto,
            input: Handle::default(),
            out: Handle::default(),
            path_in: None,
            path_out: None,
        }
    }
}

/// How closely arc length is measured and inverted, in px.
const ACCURACY: f64 = 1e-4;

/// The automatic tangent at key `i`: a third of the way to each neighbour along the line through them (a
/// Catmull–Rom curve), so the path passes smoothly through every point; none at the first and last key.
fn auto_tangent(keys: &[PathKey], i: usize) -> [f64; 2] {
    if i == 0 || i + 1 >= keys.len() {
        return [0.0, 0.0];
    }
    let (p, n) = (keys[i - 1].value, keys[i + 1].value);
    [(n[0] - p[0]) / 6.0, (n[1] - p[1]) / 6.0]
}

/// The curve of the segment from key `j - 1` to key `j`.
pub fn segment(keys: &[PathKey], j: usize) -> CubicBez {
    let (a, b) = (&keys[j - 1], &keys[j]);
    let out = a.path_out.unwrap_or_else(|| auto_tangent(keys, j - 1));
    let input = b.path_in.unwrap_or_else(|| {
        let t = auto_tangent(keys, j);
        [-t[0], -t[1]]
    });
    let (p0, p3) = (
        Point::new(a.value[0], a.value[1]),
        Point::new(b.value[0], b.value[1]),
    );
    CubicBez::new(p0, p0 + (out[0], out[1]), p3 + (input[0], input[1]), p3)
}

/// The point `f` of the way along a curve by its length. Past either end (a spring swinging past its key) it carries
/// on along the tangent there.
fn along(c: &CubicBez, f: f64) -> [f64; 2] {
    let len = c.arclen(ACCURACY);
    let p = if len <= 1e-12 {
        c.p0
    } else if f <= 0.0 {
        c.p0 + tangent(c, 0.0) * (f * len)
    } else if f >= 1.0 {
        c.p3 + tangent(c, 1.0) * ((f - 1.0) * len)
    } else {
        c.eval(c.inv_arclen(f * len, ACCURACY))
    };
    [p.x, p.y]
}

/// The unit direction of travel at parameter `s` (0 or 1), from the control points when the derivative vanishes.
fn tangent(c: &CubicBez, s: f64) -> kurbo::Vec2 {
    let d = c.deriv().eval(s).to_vec2();
    let d = if d.hypot() > 1e-12 { d } else { c.p3 - c.p0 };
    if d.hypot() > 1e-12 {
        d / d.hypot()
    } else {
        kurbo::Vec2::ZERO
    }
}

/// The position at `t`: the first key's before it, the last key's after it (a spring still settling into the last key
/// goes on), and along each segment's curve as its timing says in between.
pub fn sample_path(keys: &[PathKey], t: f64) -> [f64; 2] {
    let Some(first) = keys.first() else {
        return [0.0, 0.0];
    };
    if t <= first.at {
        return first.value;
    }
    let i = keys.iter().rposition(|k| k.at <= t).unwrap_or(0);
    let j = if i + 1 < keys.len() {
        i + 1
    } else if i > 0 && matches!(keys[i].ease, Ease::Spring { .. }) {
        i
    } else {
        return keys[i].value;
    };
    let (a, b) = (&keys[j - 1], &keys[j]);
    // the timing: a number going from 0 to 1 over the segment, with the keys' temporal handles
    let mut from = Key::new(a.at, 0.0, Ease::Linear);
    from.mode = a.mode;
    from.out = a.out;
    let mut to = Key::new(b.at, 1.0, b.ease.clone());
    to.mode = b.mode;
    to.input = b.input;
    let f = sample(&[from, to], t);
    along(&segment(keys, j), f)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(at: f64, x: f64, y: f64, ease: Ease) -> PathKey {
        PathKey::new(at, [x, y], ease)
    }
    fn close(a: [f64; 2], b: [f64; 2]) -> bool {
        (a[0] - b[0]).abs() < 1e-3 && (a[1] - b[1]).abs() < 1e-3
    }

    #[test]
    fn a_straight_linear_move_goes_at_constant_speed() {
        let keys = [
            k(0.0, 0.0, 0.0, Ease::Linear),
            k(2.0, 200.0, 100.0, Ease::Linear),
        ];
        assert!(close(sample_path(&keys, -1.0), [0.0, 0.0]));
        assert!(close(sample_path(&keys, 0.5), [50.0, 25.0]));
        assert!(close(sample_path(&keys, 1.0), [100.0, 50.0]));
        assert!(close(sample_path(&keys, 9.0), [200.0, 100.0]));
    }

    #[test]
    fn a_curved_path_is_travelled_by_its_length_and_passes_through_every_key() {
        let mut b = k(1.0, 100.0, 0.0, Ease::Linear);
        b.path_in = Some([0.0, -80.0]);
        let mut a = k(0.0, 0.0, 0.0, Ease::Linear);
        a.path_out = Some([0.0, -80.0]);
        let keys = [a, b];
        let c = segment(&keys, 1);
        let len = c.arclen(ACCURACY);
        // equal times cover equal lengths, whatever the curve's parameter does
        let mut last = sample_path(&keys, 0.0);
        for n in 1..=10 {
            let p = sample_path(&keys, n as f64 / 10.0);
            let step = ((p[0] - last[0]).powi(2) + (p[1] - last[1]).powi(2)).sqrt();
            assert!(
                (step - len / 10.0).abs() < len * 0.01,
                "step {step} of {len}"
            );
            last = p;
        }
        assert!(
            sample_path(&keys, 0.5)[1] < -40.0,
            "it bows the way its tangents point"
        );

        let three = [
            k(0.0, 0.0, 0.0, Ease::Linear),
            k(1.0, 100.0, 100.0, Ease::Linear),
            k(2.0, 200.0, 0.0, Ease::Linear),
        ];
        assert!(close(sample_path(&three, 1.0), [100.0, 100.0]));
    }

    #[test]
    fn timing_is_the_number_key_model_over_the_fraction() {
        let keys = [
            k(0.0, 0.0, 0.0, Ease::Linear),
            k(1.0, 100.0, 0.0, Ease::named("inCubic").unwrap()),
        ];
        assert!(close(sample_path(&keys, 0.5), [12.5, 0.0]));
        // a spring swings past its key along the way it arrived, and settles there
        let springy = [
            k(0.0, 0.0, 0.0, Ease::Linear),
            k(0.1, 100.0, 0.0, Ease::felt(0.5, 0.6)),
        ];
        assert!((0..80).any(|n| sample_path(&springy, n as f64 / 40.0)[0] > 100.5));
        assert!(close(sample_path(&springy, 8.0), [100.0, 0.0]));
        // a hold jumps
        let held = [
            k(0.0, 0.0, 0.0, Ease::Linear),
            k(1.0, 50.0, 50.0, Ease::Hold),
        ];
        assert!(close(sample_path(&held, 0.99), [0.0, 0.0]));
    }
}
