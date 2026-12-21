//! A keyframed number at time `t`, in the key model MOGA 1.0 keeps (the decision's minimal core, point 5, after
//! Caddis): a key pins its value at its time, and the segment from key `a` to key `b` arrives at `b.at`, eased as
//! `b` says. Four interpolations (hold, linear, smooth, bezier) with three handle modes (auto, linked, broken); the
//! named curves, CSS cubic beziers and springs are presets on top.
//!
//! A frame depends only on `t`: nothing is kept between calls, so any time is drawn on its own.

use super::ease::{Curve, bezier, felt_spring, spring};

/// How the segment that arrives at a key goes.
#[derive(Debug, Clone, PartialEq)]
pub enum Ease {
    /// keeps the previous key's value until this key's time, then jumps
    Hold,
    Linear,
    /// a bezier through automatic handles: flat at the ends and at a turn, never past its neighbours in between
    Smooth,
    /// a bezier through the handles the two keys carry (`Key::out` of the one before, `Key::input` of this one)
    Bezier,
    /// a named curve over the segment's span (`outCubic`, `inOutSine`, `outBack(1.4)`, …)
    Curve(Curve),
    /// CSS `cubic-bezier(x1, y1, x2, y2)` over the segment's span
    CubicBezier([f64; 4]),
    /// a spring that starts when the segment does and runs on its own time: stiffness `k`, damping ratio `z`. Past
    /// the last key it keeps settling into it.
    Spring {
        k: f64,
        z: f64,
    },
}

impl Ease {
    /// A spring by feel, as the source format writes it (`spring: { bounce, duration }`).
    pub fn felt(bounce: f64, duration: f64) -> Ease {
        let (k, z) = felt_spring(bounce, duration)
            .unwrap_or(((std::f64::consts::TAU / duration).powi(2), 1.0));
        Ease::Spring { k, z }
    }
    /// A preset by name: `linear`, `hold`, `smooth`, `bezier`, or any named curve. The source format's `in`, `out`
    /// and `inOut` are cubic, as they always drew.
    pub fn named(name: &str) -> Option<Ease> {
        Some(match name {
            "hold" => Ease::Hold,
            "linear" => Ease::Linear,
            "smooth" => Ease::Smooth,
            "bezier" => Ease::Bezier,
            "in" => Ease::Curve(Curve::named("inCubic")?),
            "out" => Ease::Curve(Curve::named("outCubic")?),
            "inOut" => Ease::Curve(Curve::named("inOutCubic")?),
            // CSS's `cubic-bezier(x1, y1, x2, y2)`, its x within 0–1
            other if other.starts_with("cubic-bezier(") => {
                let inner = other.strip_prefix("cubic-bezier(")?.strip_suffix(')')?;
                let v: Vec<f64> = inner
                    .split(',')
                    .map(|s| s.trim().parse().ok())
                    .collect::<Option<_>>()?;
                let [x1, y1, x2, y2] = v[..] else { return None };
                if !(0.0..=1.0).contains(&x1)
                    || !(0.0..=1.0).contains(&x2)
                    || !v.iter().all(|x| x.is_finite())
                {
                    return None;
                }
                Ease::CubicBezier([x1, y1, x2, y2])
            }
            other => Ease::Curve(Curve::named(other)?),
        })
    }
}

impl Ease {
    /// An M3 Expressive motion token, written as a document writes it: `{md.sys.motion.spring.expressive.spatial.fast}`
    /// (a spring: stiffness and damping ratio) or `{md.sys.motion.easing.emphasized}` (a cubic bezier). The values
    /// are `tokens/m3e.json`'s; a test checks them against it.
    pub fn token(name: &str) -> Option<Ease> {
        let name = name.strip_prefix('{')?.strip_suffix('}')?;
        Some(match name {
            "md.sys.motion.spring.expressive.spatial.fast" => Ease::Spring { k: 800.0, z: 0.6 },
            "md.sys.motion.spring.expressive.spatial.default" => Ease::Spring { k: 380.0, z: 0.8 },
            "md.sys.motion.spring.expressive.spatial.slow" => Ease::Spring { k: 200.0, z: 0.8 },
            "md.sys.motion.spring.expressive.effects.fast" => Ease::Spring { k: 3800.0, z: 1.0 },
            "md.sys.motion.spring.expressive.effects.default" => Ease::Spring { k: 1600.0, z: 1.0 },
            "md.sys.motion.spring.expressive.effects.slow" => Ease::Spring { k: 800.0, z: 1.0 },
            "md.sys.motion.spring.standard.spatial.fast" => Ease::Spring { k: 1400.0, z: 0.9 },
            "md.sys.motion.spring.standard.spatial.default" => Ease::Spring { k: 700.0, z: 0.9 },
            "md.sys.motion.spring.standard.spatial.slow" => Ease::Spring { k: 300.0, z: 0.9 },
            "md.sys.motion.spring.standard.effects.fast" => Ease::Spring { k: 3800.0, z: 1.0 },
            "md.sys.motion.spring.standard.effects.default" => Ease::Spring { k: 1600.0, z: 1.0 },
            "md.sys.motion.spring.standard.effects.slow" => Ease::Spring { k: 800.0, z: 1.0 },
            "md.sys.motion.easing.emphasized" => Ease::CubicBezier([0.2, 0.0, 0.0, 1.0]),
            "md.sys.motion.easing.emphasized-decelerate" => {
                Ease::CubicBezier([0.05, 0.7, 0.1, 1.0])
            }
            "md.sys.motion.easing.emphasized-accelerate" => {
                Ease::CubicBezier([0.3, 0.0, 0.8, 0.15])
            }
            "md.sys.motion.easing.standard" => Ease::CubicBezier([0.2, 0.0, 0.0, 1.0]),
            "md.sys.motion.easing.standard-decelerate" => Ease::CubicBezier([0.0, 0.0, 0.0, 1.0]),
            "md.sys.motion.easing.standard-accelerate" => Ease::CubicBezier([0.3, 0.0, 1.0, 1.0]),
            "md.sys.motion.easing.linear" => Ease::CubicBezier([0.0, 0.0, 1.0, 1.0]),
            _ => return None,
        })
    }

    /// Every motion token [`Ease::token`] knows, for lint's "did you mean".
    pub const TOKENS: &[&str] = &[
        "{md.sys.motion.spring.expressive.spatial.fast}",
        "{md.sys.motion.spring.expressive.spatial.default}",
        "{md.sys.motion.spring.expressive.spatial.slow}",
        "{md.sys.motion.spring.expressive.effects.fast}",
        "{md.sys.motion.spring.expressive.effects.default}",
        "{md.sys.motion.spring.expressive.effects.slow}",
        "{md.sys.motion.spring.standard.spatial.fast}",
        "{md.sys.motion.spring.standard.spatial.default}",
        "{md.sys.motion.spring.standard.spatial.slow}",
        "{md.sys.motion.spring.standard.effects.fast}",
        "{md.sys.motion.spring.standard.effects.default}",
        "{md.sys.motion.spring.standard.effects.slow}",
        "{md.sys.motion.easing.emphasized}",
        "{md.sys.motion.easing.emphasized-decelerate}",
        "{md.sys.motion.easing.emphasized-accelerate}",
        "{md.sys.motion.easing.standard}",
        "{md.sys.motion.easing.standard-decelerate}",
        "{md.sys.motion.easing.standard-accelerate}",
        "{md.sys.motion.easing.linear}",
    ];
}

/// How a key's two handles move together when one is edited. Only `Auto` changes what is drawn: its handles are
/// worked out from the neighbouring keys.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HandleMode {
    #[default]
    Auto,
    /// the two handles stay on one line through the key (dragging one turns the other)
    Linked,
    /// each handle moves alone
    Broken,
}

/// A handle relative to its key: `dt` seconds (≥ 0 for the outgoing handle, ≤ 0 for the incoming one) and `dv` in
/// the value's own units.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Handle {
    pub dt: f64,
    pub dv: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Key {
    pub at: f64,
    pub value: f64,
    /// how the segment arriving at this key goes
    pub ease: Ease,
    /// Camera zoom interpolates ratios after easing when both ends are positive.
    pub geometric: bool,
    pub mode: HandleMode,
    /// the incoming handle (towards the key before)
    pub input: Handle,
    /// the outgoing handle (towards the key after)
    pub out: Handle,
    /// a live key: its value is a measure read on every frame (`depthOf("hero")`), the index the caller resolves;
    /// `value` is then the last value it had, for tools that need a number
    pub live: Option<u32>,
}

impl Key {
    pub fn new(at: f64, value: f64, ease: Ease) -> Key {
        Key {
            at,
            value,
            ease,
            geometric: false,
            mode: HandleMode::Auto,
            input: Handle::default(),
            out: Handle::default(),
            live: None,
        }
    }

    fn between(&self, a: f64, b: f64, progress: f64) -> f64 {
        if self.geometric && a > 0.0 && b > 0.0 {
            if progress == 0.0 || a == b {
                return a;
            }
            if progress == 1.0 {
                return b;
            }
            a * (b / a).powf(progress)
        } else {
            a + (b - a) * progress
        }
    }

    /// After the outgoing handle was dragged: a linked key turns its incoming handle onto the same line, keeping
    /// that handle's length in time.
    pub fn link_from_out(&mut self) {
        if self.mode == HandleMode::Linked && self.out.dt > 0.0 {
            let slope = self.out.dv / self.out.dt;
            self.input.dv = slope * self.input.dt;
        }
    }
    /// After the incoming handle was dragged: the same, the other way.
    pub fn link_from_input(&mut self) {
        if self.mode == HandleMode::Linked && self.input.dt < 0.0 {
            let slope = self.input.dv / self.input.dt;
            self.out.dv = slope * self.out.dt;
        }
    }
}

/// The slope an automatic handle takes at key `i`: flat at the first and last key and where the value turns,
/// otherwise the slope between its neighbours, limited so the curve never swings past them (Fritsch–Carlson).
fn auto_slope(keys: &[Key], i: usize) -> f64 {
    if i == 0 || i + 1 >= keys.len() {
        return 0.0;
    }
    let (p, k, n) = (&keys[i - 1], &keys[i], &keys[i + 1]);
    let left = (k.value - p.value) / (k.at - p.at).max(1e-9);
    let right = (n.value - k.value) / (n.at - k.at).max(1e-9);
    if left * right <= 0.0 {
        return 0.0;
    }
    let m = (n.value - p.value) / (n.at - p.at).max(1e-9);
    let limit = 3.0 * left.abs().min(right.abs());
    m.signum() * m.abs().min(limit)
}

/// The handles a bezier segment from key `i - 1` to key `i` is drawn through, as absolute (dt, dv) from each key.
fn handles(keys: &[Key], i: usize, auto: bool) -> (Handle, Handle) {
    let (a, b) = (&keys[i - 1], &keys[i]);
    let span = b.at - a.at;
    let third = span / 3.0;
    let out = if auto || a.mode == HandleMode::Auto {
        Handle {
            dt: third,
            dv: auto_slope(keys, i - 1) * third,
        }
    } else {
        a.out
    };
    let input = if auto || b.mode == HandleMode::Auto {
        Handle {
            dt: -third,
            dv: -auto_slope(keys, i) * third,
        }
    } else {
        b.input
    };
    // a handle longer than its segment would make time run backwards: clamp it, keeping its slope
    let clamp = |h: Handle, sign: f64| {
        let dt = (h.dt * sign).clamp(0.0, span) * sign;
        let dv = if h.dt == 0.0 { 0.0 } else { h.dv * dt / h.dt };
        Handle { dt, dv }
    };
    (clamp(out, 1.0), clamp(input, -1.0))
}

/// A cubic in (time, value) from key a to key b through its handles, at time `t`: x(s) = t solved by bisection.
fn bezier_segment(a: &Key, b: &Key, out: Handle, input: Handle, t: f64) -> f64 {
    let (x0, x1, x2, x3) = (a.at, a.at + out.dt, b.at + input.dt, b.at);
    let (y0, y1, y2, y3) = (a.value, a.value + out.dv, b.value + input.dv, b.value);
    let cubic = |p0: f64, p1: f64, p2: f64, p3: f64, s: f64| {
        let r = 1.0 - s;
        r * r * r * p0 + 3.0 * r * r * s * p1 + 3.0 * r * s * s * p2 + s * s * s * p3
    };
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..48 {
        let m = (lo + hi) / 2.0;
        if cubic(x0, x1, x2, x3, m) < t {
            lo = m;
        } else {
            hi = m;
        }
    }
    cubic(y0, y1, y2, y3, (lo + hi) / 2.0)
}

/// The value of a keyframed number at `t`: the first key's value before it, the last key's after it (a spring
/// still settling into the last key goes on), each segment eased into its key.
pub fn sample(keys: &[Key], t: f64) -> f64 {
    let Some(first) = keys.first() else {
        return 0.0;
    };
    if t <= first.at {
        return first.value;
    }
    // the segment that is running ends at the first key after t
    let i = keys.iter().rposition(|k| k.at <= t).unwrap_or(0);
    if keys[i].geometric && t == keys[i].at {
        return keys[i].value;
    }
    let j = if i + 1 < keys.len() {
        i + 1
    } else if i > 0 && matches!(keys[i].ease, Ease::Spring { .. }) {
        i
    } else {
        return keys[i].value;
    };
    let (a, b) = (&keys[j - 1], &keys[j]);
    let span = (b.at - a.at).max(1e-9);
    let u = ((t - a.at) / span).clamp(0.0, 1.0);
    let p = match &b.ease {
        Ease::Hold => return if t >= b.at { b.value } else { a.value },
        // Opposite values cancel at the time midpoint. Dividing rounded differences
        // (e.g. frames 10, 15, 20 at 30 fps) can put u one bit past half, changing a noise seed.
        Ease::Linear
            if a.value == -b.value
                && t > a.at
                && b.at - a.at >= 1e-9
                && t == a.at.midpoint(b.at) =>
        {
            return 0.0;
        }
        Ease::Linear => u,
        Ease::Curve(c) => c.at(u),
        Ease::CubicBezier(p) => bezier(u, *p),
        Ease::Spring { k, z } => spring(t - a.at, *k, *z),
        Ease::Smooth | Ease::Bezier => {
            let (out, input) = handles(keys, j, b.ease == Ease::Smooth);
            let v = bezier_segment(a, b, out, input, t);
            if !b.geometric || a.value <= 0.0 || b.value <= 0.0 {
                return v;
            }
            if a.value == b.value {
                return a.value;
            }
            (v - a.value) / (b.value - a.value)
        }
    };
    b.between(a.value, b.value, p)
}

/// The value of keys that may be live at `t`: each live key takes the value `resolve(index, t)` has on this frame,
/// then the segment eases between those values as `sample` does. A segment that touches a live key keeps its shape
/// whatever the ends come to: its handles are read against the values the keys were authored with, as a progress
/// from 0 to 1, so dragging them changes how fast it goes over, not where it goes.
pub fn sample_live(keys: &[Key], t: f64, resolve: &dyn Fn(u32, f64) -> f64) -> f64 {
    if keys.iter().all(|k| k.live.is_none()) {
        return sample(keys, t);
    }
    let at = |k: &Key| k.live.map_or(k.value, |i| resolve(i, t));
    let i = keys.iter().rposition(|k| k.at <= t);
    if let Some(i) = i
        && keys[i].geometric
        && t == keys[i].at
    {
        return at(&keys[i]);
    }
    let shaped = i.filter(|&i| {
        i + 1 < keys.len()
            && (keys[i].live.is_some() || keys[i + 1].live.is_some())
            && matches!(keys[i + 1].ease, Ease::Smooth | Ease::Bezier)
    });
    let Some(i) = shaped else {
        let now: Vec<Key> = keys
            .iter()
            .map(|k| Key {
                value: at(k),
                ..k.clone()
            })
            .collect();
        return sample(&now, t);
    };
    // the segment alone from 0 to 1, its handles scaled by the span it was authored over
    let (a, b) = (&keys[i], &keys[i + 1]);
    let span = b.value - a.value;
    let scale = if span.abs() > 1e-9 { 1.0 / span } else { 1.0 };
    let (out, input) = handles(&keys[i..=i + 1], 1, b.ease == Ease::Smooth);
    let unit = |k: &Key, value: f64| Key { value, ..k.clone() };
    let p = bezier_segment(
        &unit(a, 0.0),
        &unit(b, 1.0),
        Handle {
            dt: out.dt,
            dv: out.dv * scale,
        },
        Handle {
            dt: input.dt,
            dv: input.dv * scale,
        },
        t,
    );
    let (from, to) = (at(a), at(b));
    b.between(from, to, p)
}

/// How long past the last key a spring that arrives there is integrated before it counts as settled.
const SPRING_TAIL: f64 = 10.0;
/// Simpson's steps over an eased stretch, at least and per second: the same steps on every machine, so a
/// clip's source time (`integral` of its speed) is the same number wherever it is drawn.
const SIMPSON_STEPS: usize = 64;
const SIMPSON_PER_SECOND: f64 = 240.0;

/// The area under a keyframed number from `t0` to `t1` (negative when `t1 < t0`): a clip's source time is its speed's
/// integral over the clip's own time (docs/decisions/media.md#speed). Before the first key and after the last the
/// value holds (a spring into the last key settles first); a hold segment is its first key's value, a linear one the
/// mean of its ends, exactly; any other ease is Simpson's rule over the segment with a fixed number of steps.
pub fn integral(keys: &[Key], t0: f64, t1: f64) -> f64 {
    if t1 < t0 {
        return -integral(keys, t1, t0);
    }
    let (Some(first), Some(last)) = (keys.first(), keys.last()) else {
        return 0.0;
    };
    let settled = if keys.len() > 1 && matches!(last.ease, Ease::Spring { .. }) {
        last.at + SPRING_TAIL
    } else {
        last.at
    };
    let mut sum = 0.0;
    // before the first key: its value
    if t0 < first.at {
        sum += first.value * (t1.min(first.at) - t0);
    }
    for j in 1..keys.len() {
        let (a, b) = (&keys[j - 1], &keys[j]);
        let (x, y) = (t0.max(a.at), t1.min(b.at));
        if y <= x {
            continue;
        }
        sum += match &b.ease {
            Ease::Hold => a.value * (y - x),
            Ease::Linear => (y - x) * (sample(keys, x) + sample(keys, y)) / 2.0,
            _ => simpson(keys, x, y, steps(x, y)),
        };
    }
    // past the last key: a spring settling into it, then its value
    if t1 > last.at {
        let x = t0.max(last.at);
        let y = t1.min(settled);
        if y > x {
            sum += simpson(keys, x, y, steps(x, y));
        }
        let x = t0.max(settled);
        if t1 > x {
            sum += last.value * (t1 - x);
        }
    }
    sum
}

/// Simpson's steps over [x, y]: at least [`SIMPSON_STEPS`], and [`SIMPSON_PER_SECOND`] over a long stretch.
fn steps(x: f64, y: f64) -> usize {
    SIMPSON_STEPS.max(((y - x) * SIMPSON_PER_SECOND).ceil() as usize)
}

/// Simpson's rule for `sample` over [x, y] in `steps` steps (rounded up to an even number).
fn simpson(keys: &[Key], x: f64, y: f64, steps: usize) -> f64 {
    let n = steps.max(2).next_multiple_of(2);
    let h = (y - x) / n as f64;
    let mut sum = sample(keys, x) + sample(keys, y);
    for i in 1..n {
        sum += sample(keys, x + h * i as f64) * if i % 2 == 1 { 4.0 } else { 2.0 };
    }
    sum * h / 3.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(at: f64, value: f64, ease: Ease) -> Key {
        Key::new(at, value, ease)
    }

    #[test]
    fn linear_crossings_preserve_neighbouring_samples_and_authored_values() {
        let a = 10.0 / 30.0;
        let b = 20.0 / 30.0;
        for sign in [-1.0, 1.0] {
            let keys = [
                k(a, -sign * 0.25, Ease::Linear),
                k(b, sign * 0.25, Ease::Linear),
            ];
            assert_eq!(sample(&keys, 0.5), 0.0);
            for t in [0.5_f64.next_down(), 0.5_f64.next_up()] {
                let expected = sign * (-0.25 + 0.5 * ((t - a) / (b - a)));
                assert_ne!(expected, 0.0);
                assert_eq!(sample(&keys, t), expected);
            }
            for v in [
                5.551115123125783e-17,
                1.0_f64.next_down(),
                1.0_f64.next_up(),
            ] {
                let explicit = [
                    keys[0].clone(),
                    k(0.5, sign * v, Ease::Linear),
                    keys[1].clone(),
                ];
                assert_eq!(sample(&explicit, 0.5), sign * v);
                let ramp = [
                    k(0.0, 0.0, Ease::Linear),
                    k(1.0, sign * v * 2.0, Ease::Linear),
                ];
                assert_eq!(sample(&ramp, 0.5), sign * v);
            }
        }
    }

    #[test]
    fn a_live_key_eases_between_what_it_reads_on_each_frame() {
        // follows one measure, then moves over to another between 3 s and 3.6 s
        let live = |at: f64, i: u32, ease: Ease| Key {
            live: Some(i),
            ..k(at, 0.0, ease)
        };
        let keys = [
            live(0.0, 0, Ease::Linear),
            live(3.0, 0, Ease::Linear),
            live(3.6, 1, Ease::Linear),
        ];
        let resolve = |i: u32, t: f64| if i == 0 { 100.0 + t } else { -500.0 };
        assert_eq!(sample_live(&keys, 1.0, &resolve), 101.0);
        assert_eq!(sample_live(&keys, 3.0, &resolve), 103.0);
        assert!((sample_live(&keys, 3.3, &resolve) - (103.3 - 500.0) / 2.0).abs() < 1e-9);
        assert_eq!(sample_live(&keys, 5.0, &resolve), -500.0);
        // keys that are not live sample as before
        let plain = [k(0.0, 0.0, Ease::Linear), k(1.0, 10.0, Ease::Linear)];
        assert_eq!(sample_live(&plain, 0.5, &resolve), 5.0);
    }

    #[test]
    fn a_live_segment_keeps_its_curve_whatever_its_ends_read() {
        // eases in and out between two measures; the same progress at the same time, however far apart they are
        let live = |at: f64, i: u32| Key {
            live: Some(i),
            ..k(at, 0.0, Ease::Smooth)
        };
        let keys = [live(1.0, 0), live(3.0, 1)];
        let near = |i: u32, _: f64| if i == 0 { 100.0 } else { 400.0 };
        let far = |i: u32, _: f64| if i == 0 { 100.0 } else { 300.0 };
        let progress = |f: &dyn Fn(u32, f64) -> f64, to: f64, t: f64| {
            (sample_live(&keys, t, f) - 100.0) / (to - 100.0)
        };
        for t in [1.2, 1.5, 2.0, 2.7] {
            let p = progress(&near, 400.0, t);
            assert!((p - progress(&far, 300.0, t)).abs() < 1e-9);
            assert!(p > 0.0 && p < 1.0);
        }
        assert!(
            (progress(&near, 400.0, 2.0) - 0.5).abs() < 1e-9,
            "symmetric"
        );
        assert!(progress(&near, 400.0, 1.2) < 0.2 / 2.0, "starts slow");
        assert_eq!(sample_live(&keys, 3.0, &near), 400.0);
    }

    #[test]
    fn held_before_and_after() {
        let keys = [k(1.0, 10.0, Ease::Linear), k(2.0, 20.0, Ease::Linear)];
        assert_eq!(sample(&keys, 0.0), 10.0);
        assert_eq!(sample(&keys, 1.5), 15.0);
        assert_eq!(sample(&keys, 3.0), 20.0);
        assert_eq!(sample(&[], 1.0), 0.0);
    }

    #[test]
    fn hold_jumps_at_its_key() {
        let keys = [k(0.0, 0.0, Ease::Linear), k(1.0, 5.0, Ease::Hold)];
        assert_eq!(sample(&keys, 0.999), 0.0);
        assert_eq!(sample(&keys, 1.0), 5.0);
    }

    #[test]
    fn a_spring_keeps_settling_past_the_last_key() {
        let keys = [k(0.0, 0.0, Ease::Linear), k(0.2, 1.0, Ease::felt(0.4, 0.8))];
        assert!(sample(&keys, 0.2) < 1.0, "not there yet when its key comes");
        assert!((sample(&keys, 6.0) - 1.0).abs() < 1e-6);
    }

    #[test]
    fn smooth_never_swings_past_its_neighbours() {
        let keys = [
            k(0.0, 0.0, Ease::Linear),
            k(1.0, 10.0, Ease::Smooth),
            k(1.2, 11.0, Ease::Smooth),
            k(3.0, 0.0, Ease::Smooth),
        ];
        let mut t = 0.0;
        while t <= 3.0 {
            let v = sample(&keys, t);
            assert!((-1e-9..=11.0 + 1e-9).contains(&v), "{v} at {t}");
            t += 0.01;
        }
        // flat where the value turns, so the peak is the key itself
        assert!((sample(&keys, 1.2) - 11.0).abs() < 1e-9);
    }

    #[test]
    fn bezier_reads_the_handles_and_linked_keeps_them_on_one_line() {
        let mut a = k(0.0, 0.0, Ease::Linear);
        a.mode = HandleMode::Broken;
        a.out = Handle { dt: 0.5, dv: 0.0 };
        let mut b = k(1.0, 1.0, Ease::Bezier);
        b.mode = HandleMode::Broken;
        b.input = Handle { dt: -0.5, dv: 0.0 };
        let keys = [a, b];
        // flat handles of a third or more make an ease-in-out: symmetric about the middle
        assert!((sample(&keys, 0.5) - 0.5).abs() < 1e-9);
        assert!(sample(&keys, 0.2) < 0.2);

        let mut l = k(1.0, 0.0, Ease::Linear);
        l.mode = HandleMode::Linked;
        l.input = Handle { dt: -0.2, dv: 0.0 };
        l.out = Handle { dt: 0.4, dv: 2.0 };
        l.link_from_out();
        assert!((l.input.dv - -1.0).abs() < 1e-12);
    }

    #[test]
    fn a_long_handle_is_clamped_to_its_segment() {
        let mut a = k(0.0, 0.0, Ease::Linear);
        a.mode = HandleMode::Broken;
        a.out = Handle { dt: 5.0, dv: 5.0 };
        let mut b = k(1.0, 1.0, Ease::Bezier);
        b.mode = HandleMode::Broken;
        let keys = [a, b];
        let mut last = f64::NEG_INFINITY;
        for n in 0..=100 {
            let v = sample(&keys, n as f64 / 100.0);
            assert!(v.is_finite());
            last = v;
        }
        assert!((last - 1.0).abs() < 1e-9);
    }

    #[test]
    fn named_presets_cover_the_source_formats_eases() {
        for n in [
            "linear",
            "in",
            "out",
            "inOut",
            "hold",
            "smooth",
            "bezier",
            "outBack(1.4)",
        ] {
            assert!(Ease::named(n).is_some(), "{n}");
        }
        assert!(Ease::named("bounceOut").is_none());
        assert_eq!(
            Ease::named("cubic-bezier(0.7, 0, 0.2, 1)"),
            Some(Ease::CubicBezier([0.7, 0.0, 0.2, 1.0]))
        );
        assert!(Ease::named("cubic-bezier(1.2, 0, 0.2, 1)").is_none());
    }

    #[test]
    fn integral_of_linear_and_hold_segments_is_exact() {
        // 1 → 3 over 2 s: area 4; then held at 3
        let keys = [k(0.0, 1.0, Ease::Linear), k(2.0, 3.0, Ease::Linear)];
        assert_eq!(integral(&keys, 0.0, 2.0), 4.0);
        assert_eq!(integral(&keys, 2.0, 3.0), 3.0);
        assert_eq!(integral(&keys, -1.0, 0.0), 1.0);
        assert_eq!(integral(&keys, 0.0, 1.0), 1.5);
        assert_eq!(integral(&keys, 1.0, 0.0), -1.5);
        // a hold: 1 until 1 s, then 0 (a freeze)
        let freeze = [
            k(0.0, 1.0, Ease::Linear),
            k(1.0, 0.0, Ease::Hold),
            k(3.0, 1.0, Ease::Hold),
        ];
        assert_eq!(integral(&freeze, 0.0, 1.0), 1.0);
        assert_eq!(integral(&freeze, 0.0, 3.0), 1.0);
        assert_eq!(integral(&freeze, 0.0, 4.0), 2.0);
        assert_eq!(integral(&[], 0.0, 4.0), 0.0);
    }

    #[test]
    fn integral_of_an_eased_segment_matches_a_fine_sum() {
        for ease in [
            Ease::Smooth,
            Ease::CubicBezier([0.4, 0.0, 0.2, 1.0]),
            Ease::felt(0.3, 0.6),
        ] {
            let keys = [k(0.5, 1.0, Ease::Linear), k(2.5, 4.0, ease.clone())];
            for (t0, t1) in [(0.0, 3.0), (0.7, 1.9), (1.0, 14.0)] {
                let n = 200_000;
                let h = (t1 - t0) / n as f64;
                let fine: f64 = (0..n)
                    .map(|i| sample(&keys, t0 + h * (i as f64 + 0.5)) * h)
                    .sum();
                let got = integral(&keys, t0, t1);
                assert!(
                    (got - fine).abs() < 1e-5,
                    "{ease:?} {t0}..{t1}: {got} vs {fine}"
                );
            }
        }
    }
}
