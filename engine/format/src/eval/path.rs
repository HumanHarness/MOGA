//! A position moving along a path: keys of points, 2D for an element (`[x, y]`) or 3D for a camera and its target
//! (`[x, y, z]`), whose spatial path (the curve through the points, with tangents) is kept apart from their timing (how
//! fast the point travels along it), as After Effects keeps a motion path and its speed graph. The timing is the 1D
//! key model of [`super::keys`] over the fraction of each segment's arc length, so a segment eases, springs or holds
//! exactly as a number does, and its temporal handles are `[seconds, fraction]`.

use super::keys::{Ease, Handle, HandleMode, Key, sample};

/// A position key, of `N` components (2 or 3).
#[derive(Debug, Clone, PartialEq)]
pub struct PathKey<const N: usize = 2> {
    pub at: f64,
    pub value: [f64; N],
    /// how the point travels the segment that arrives at this key
    pub ease: Ease,
    /// temporal handles, as a number key's, over the fraction 0–1 of the segment
    pub mode: HandleMode,
    pub input: Handle,
    pub out: Handle,
    /// spatial tangents, in px from the key; `None` is automatic (a smooth curve through the points)
    pub path_in: Option<[f64; N]>,
    pub path_out: Option<[f64; N]>,
}

impl<const N: usize> PathKey<N> {
    pub fn new(at: f64, value: [f64; N], ease: Ease) -> PathKey<N> {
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

/// How closely arc length is inverted, in px.
const ACCURACY: f64 = 1e-4;

fn add<const N: usize>(a: [f64; N], b: [f64; N], k: f64) -> [f64; N] {
    std::array::from_fn(|n| a[n] + b[n] * k)
}
fn norm<const N: usize>(a: [f64; N]) -> f64 {
    a.iter().map(|v| v * v).sum::<f64>().sqrt()
}

/// A cubic bezier segment in `N` dimensions: its four control points.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Cubic<const N: usize>(pub [[f64; N]; 4]);

/// 8-point Gauss–Legendre nodes and weights on [-1, 1] (the positive half; the rest mirror it).
const GL: [(f64, f64); 4] = [
    (0.183_434_642_495_649_8, 0.362_683_783_378_362),
    (0.525_532_409_916_329, 0.313_706_645_877_887_3),
    (0.796_666_477_413_626_7, 0.222_381_034_453_374_5),
    (0.960_289_856_497_536_3, 0.101_228_536_290_376_26),
];
/// Pieces a segment's length is summed over: a cubic's speed is smooth on each, so 8-point quadrature is exact to far
/// under a pixel even round a tight bend.
const PIECES: usize = 16;

impl<const N: usize> Cubic<N> {
    pub fn eval(&self, s: f64) -> [f64; N] {
        let [p0, p1, p2, p3] = self.0;
        let r = 1.0 - s;
        let (a, b, c, d) = (r * r * r, 3.0 * r * r * s, 3.0 * r * s * s, s * s * s);
        std::array::from_fn(|n| a * p0[n] + b * p1[n] + c * p2[n] + d * p3[n])
    }
    fn deriv(&self, s: f64) -> [f64; N] {
        let [p0, p1, p2, p3] = self.0;
        let r = 1.0 - s;
        let (a, b, c) = (3.0 * r * r, 6.0 * r * s, 3.0 * s * s);
        std::array::from_fn(|n| a * (p1[n] - p0[n]) + b * (p2[n] - p1[n]) + c * (p3[n] - p2[n]))
    }
    /// The length from parameter `from` to `to`.
    fn length(&self, from: f64, to: f64) -> f64 {
        let (mid, half) = ((from + to) / 2.0, (to - from) / 2.0);
        GL.iter()
            .map(|(x, w)| w * (norm(self.deriv(mid - half * x)) + norm(self.deriv(mid + half * x))))
            .sum::<f64>()
            * half
    }
    /// The whole segment's length.
    pub fn arclen(&self) -> f64 {
        (0..PIECES)
            .map(|i| self.length(i as f64 / PIECES as f64, (i + 1) as f64 / PIECES as f64))
            .sum()
    }
    /// The parameter `length` along the segment from its start.
    fn inv_arclen(&self, length: f64) -> f64 {
        // the piece it falls in, then Newton's method kept inside that piece
        let mut run = 0.0;
        for i in 0..PIECES {
            let (a, b) = (i as f64 / PIECES as f64, (i + 1) as f64 / PIECES as f64);
            let l = self.length(a, b);
            if run + l >= length || i + 1 == PIECES {
                let want = length - run;
                let (mut lo, mut hi) = (a, b);
                let mut s = a + (b - a) * (want / l.max(1e-12)).clamp(0.0, 1.0);
                for _ in 0..40 {
                    let err = self.length(a, s) - want;
                    if err.abs() < ACCURACY {
                        break;
                    }
                    if err > 0.0 {
                        hi = s;
                    } else {
                        lo = s;
                    }
                    let speed = norm(self.deriv(s));
                    let next = s - err / speed.max(1e-12);
                    s = if next > lo && next < hi {
                        next
                    } else {
                        (lo + hi) / 2.0
                    };
                }
                return s;
            }
            run += l;
        }
        1.0
    }
    /// The unit direction of travel at parameter `s` (0 or 1), from the control points when the derivative vanishes.
    fn tangent(&self, s: f64) -> [f64; N] {
        let d = self.deriv(s);
        let d = if norm(d) > 1e-12 {
            d
        } else {
            add(self.0[3], self.0[0], -1.0)
        };
        let l = norm(d);
        if l > 1e-12 {
            d.map(|v| v / l)
        } else {
            [0.0; N]
        }
    }
}

/// The automatic tangent at key `i`: a third of the way to each neighbour along the line through them (a
/// Catmull–Rom curve), so the path passes smoothly through every point; none at the first and last key.
fn auto_tangent<const N: usize>(keys: &[PathKey<N>], i: usize) -> [f64; N] {
    if i == 0 || i + 1 >= keys.len() {
        return [0.0; N];
    }
    let (p, n) = (keys[i - 1].value, keys[i + 1].value);
    std::array::from_fn(|c| (n[c] - p[c]) / 6.0)
}

/// The curve of the segment from key `j - 1` to key `j`.
pub fn segment<const N: usize>(keys: &[PathKey<N>], j: usize) -> Cubic<N> {
    let (a, b) = (&keys[j - 1], &keys[j]);
    let out = a.path_out.unwrap_or_else(|| auto_tangent(keys, j - 1));
    let input = b
        .path_in
        .unwrap_or_else(|| auto_tangent(keys, j).map(|v| -v));
    Cubic([
        a.value,
        add(a.value, out, 1.0),
        add(b.value, input, 1.0),
        b.value,
    ])
}

/// The point `f` of the way along a curve by its length. Past either end (a spring swinging past its key) it carries
/// on along the tangent there.
fn along<const N: usize>(c: &Cubic<N>, f: f64) -> [f64; N] {
    let len = c.arclen();
    if len <= 1e-12 {
        c.0[0]
    } else if f <= 0.0 {
        add(c.0[0], c.tangent(0.0), f * len)
    } else if f >= 1.0 {
        add(c.0[3], c.tangent(1.0), (f - 1.0) * len)
    } else {
        c.eval(c.inv_arclen(f * len))
    }
}

/// The position at `t`: the first key's before it, the last key's after it (a spring still settling into the last key
/// goes on), and along each segment's curve as its timing says in between.
pub fn sample_path<const N: usize>(keys: &[PathKey<N>], t: f64) -> [f64; N] {
    let Some(first) = keys.first() else {
        return [0.0; N];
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
        let len = c.arclen();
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
    fn its_length_is_kurbos() {
        use kurbo::{CubicBez, ParamCurveArclen};
        for pts in [
            [[0.0, 0.0], [0.0, -80.0], [100.0, -80.0], [100.0, 0.0]],
            [[0.0, 0.0], [300.0, 0.0], [-200.0, 0.0], [100.0, 0.0]],
            [[0.0, 0.0], [100.0, 100.0], [0.0, 100.0], [100.0, 0.0]],
        ] {
            let ours = Cubic(pts).arclen();
            let p = pts.map(|[x, y]| kurbo::Point::new(x, y));
            let theirs = CubicBez::new(p[0], p[1], p[2], p[3]).arclen(1e-9);
            assert!((ours - theirs).abs() < 1e-3, "{ours} against {theirs}");
        }
    }

    #[test]
    fn a_camera_moves_along_a_path_in_depth() {
        let mut a = PathKey::new(0.0, [0.0, 0.0, 400.0], Ease::Linear);
        a.path_out = Some([0.0, 0.0, -120.0]);
        let mut b = PathKey::new(2.0, [0.0, -40.0, 0.0], Ease::Linear);
        b.path_in = Some([0.0, 0.0, 120.0]);
        let keys = [a, b];
        assert_eq!(sample_path(&keys, 0.0), [0.0, 0.0, 400.0]);
        assert_eq!(sample_path(&keys, 5.0), [0.0, -40.0, 0.0]);
        // constant speed along the curve in three dimensions
        let len = segment(&keys, 1).arclen();
        let mut last = sample_path(&keys, 0.0);
        for n in 1..=8 {
            let p = sample_path(&keys, n as f64 / 4.0);
            let step = norm(add(p, last, -1.0));
            assert!(
                (step - len / 8.0).abs() < len * 0.005,
                "step {step} of {len}"
            );
            last = p;
        }
        // a third key bends the path smoothly through it
        let three = [
            PathKey::new(0.0, [0.0, 0.0, 0.0], Ease::Linear),
            PathKey::new(1.0, [100.0, 0.0, -100.0], Ease::Linear),
            PathKey::new(2.0, [200.0, 0.0, 0.0], Ease::Linear),
        ];
        let p = sample_path(&three, 1.0);
        assert!(norm(add(p, [100.0, 0.0, -100.0], -1.0)) < 1e-3, "{p:?}");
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
