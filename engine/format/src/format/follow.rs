//! A camera that follows a layer through a spring (`follow={ref("carrier")}`, `followSpring={{ bounce, duration }}`;
//! docs/decisions/camera.md §4c, issue 627). The eye is the followed layer's centre, carried through the spring, plus
//! the camera's own `x`, `y`, `z` as an offset, so nothing is baked into keys.
//!
//! The spring is the one eases use (`eval::ease::spring`: mass 1, stiffness k, damping ratio z, damped on the eye's
//! own speed), driven by the layer's centre sampled once a frame and joined by straight lines. Before the camera's
//! `start` the layer is taken as held where it is then, so the eye starts at rest on it. Between two samples the
//! motion is solved in closed form, so a frame costs one sample and a few exponentials per frame of its window.
//!
//! Nothing is kept between frames: a frame is worked out from a window ending at it, the camera's whole life when that
//! is short, else the time the spring takes to forget (its slowest mode down to 1e-4), at most `MAX_WINDOW`; a window
//! that does not reach `start` begins in the steady lag of the layer's speed there. So scrubbing to a frame draws what
//! playing to it draws, in any order and on any thread.
use super::{At, Kind, Node, Param, Scope, Value, within};

/// The longest window a frame reads, in seconds: a bouncy, slow spring forgets more slowly than this, and is cut here.
pub(super) const MAX_WINDOW: f64 = 20.0;
/// How far the slowest mode of the spring has died down where a window starts.
const FORGET: f64 = 1e-4;

/// A spring by its angular frequency and damping ratio.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Spring {
    pub w: f64,
    pub z: f64,
}

impl Spring {
    /// The default when `followSpring` is left out: no bounce, half a second (`{ bounce: 0, duration: 0.5 }`).
    pub const DEFAULT: Spring = Spring {
        w: std::f64::consts::TAU / 0.5,
        z: 1.0,
    };

    pub fn of(k: f64, z: f64) -> Spring {
        Spring { w: k.sqrt(), z }
    }

    /// Seconds for its slowest mode to die down to `FORGET`, at most `MAX_WINDOW`.
    pub fn window(&self) -> f64 {
        let slowest = if self.z < 1.0 {
            self.z * self.w
        } else {
            self.w * (self.z - (self.z * self.z - 1.0).max(0.0).sqrt())
        };
        if slowest > 0.0 {
            ((1.0 / FORGET).ln() / slowest).min(MAX_WINDOW)
        } else {
            MAX_WINDOW
        }
    }

    /// The free motion of an offset `h` moving at `v` after `s` seconds (no force but the spring's).
    fn free(&self, h: f64, v: f64, s: f64) -> (f64, f64) {
        let Spring { w, z } = *self;
        if (z - 1.0).abs() < 1e-9 {
            let b = v + w * h;
            let e = (-w * s).exp();
            return (e * (h + b * s), e * (b - w * (h + b * s)));
        }
        if z < 1.0 {
            let (sg, wd) = (z * w, w * (1.0 - z * z).sqrt());
            let b = (v + sg * h) / wd;
            let e = (-sg * s).exp();
            let (c, sn) = ((wd * s).cos(), (wd * s).sin());
            return (
                e * (h * c + b * sn),
                e * ((b * wd - sg * h) * c - (h * wd + sg * b) * sn),
            );
        }
        let r = (z * z - 1.0).sqrt();
        let (r1, r2) = (-w * (z - r), -w * (z + r));
        let c1 = (v - r2 * h) / (r1 - r2);
        let c2 = h - c1;
        let (e1, e2) = ((r1 * s).exp(), (r2 * s).exp());
        (c1 * e1 + c2 * e2, r1 * c1 * e1 + r2 * c2 * e2)
    }

    /// Where an eye following `points` (at `times`, ascending, the last the frame) is at the last time. `rest`: the
    /// first time is the camera's start, before which the layer held still, so the eye is at rest on it; otherwise
    /// the eye starts in the steady lag of the first stretch's speed.
    pub fn follow(&self, times: &[f64], points: &[[f64; 3]], rest: bool) -> [f64; 3] {
        let n = times.len();
        let last = points[n - 1];
        if n < 2 {
            return last;
        }
        let mut out = last;
        for (axis, out) in out.iter_mut().enumerate() {
            let slope = |j: usize| {
                let dt = times[j + 1] - times[j];
                if dt > 0.0 {
                    (points[j + 1][axis] - points[j][axis]) / dt
                } else {
                    0.0
                }
            };
            let lag = |m: f64| -2.0 * self.z * m / self.w;
            // e: the eye less the layer, v: how fast e changes
            let (mut e, mut v, mut before) = if rest {
                (0.0, 0.0, 0.0)
            } else {
                (lag(slope(0)), 0.0, slope(0))
            };
            for j in 0..n - 1 {
                let m = slope(j);
                // the layer's speed changes here and the eye's does not
                v -= m - before;
                before = m;
                let (h, nv) = self.free(e - lag(m), v, times[j + 1] - times[j]);
                e = h + lag(m);
                v = nv;
            }
            *out += e;
        }
        out
    }
}

/// The spring a camera's `followSpring` names, or the default.
pub(super) fn spring_of(c: &Node) -> Spring {
    match c.prop("followSpring") {
        Some(Param::Fixed(Value::Spring { k, z })) => Spring::of(*k, *z),
        _ => Spring::DEFAULT,
    }
}

impl Node {
    /// The layer this camera follows, when it is a camera with `follow`.
    pub(super) fn followed(&self) -> Option<&str> {
        match (self.kind, self.prop("follow")) {
            (Kind::Camera, Some(Param::Fixed(Value::Str(id)))) if !id.is_empty() => Some(id),
            _ => None,
        }
    }
}

/// The eye of a camera that follows a layer, at `t`: the layer's centre through the spring, plus `offset` (its own
/// x, y, z at `t`). None when it follows nothing, or the layer is not found beside it.
pub(super) fn eye(c: &Node, siblings: &[Node], t: At, offset: [f64; 3]) -> Option<[f64; 3]> {
    let id = c.followed()?;
    let spring = spring_of(c);
    let fps = if t.fps > 0.0 { t.fps } else { 30.0 };
    let start = c.window_start().unwrap_or(0.0).min(t.t);
    let window = spring.window();
    let (from, rest) = if t.t - start <= window {
        (start, true)
    } else {
        (t.t - window, false)
    };
    // whole frames back from t, the first stretch cut short at `from`
    let steps = ((t.t - from) * fps - 1e-9).ceil().max(0.0) as usize;
    let mut times = Vec::with_capacity(steps + 1);
    times.push(from);
    for j in (0..steps).rev() {
        let s = t.t - j as f64 / fps;
        if s > from {
            times.push(s);
        }
    }
    let mut points = Vec::with_capacity(times.len());
    for &s in &times {
        let at = At {
            t: s,
            dx: 0.0,
            dy: 0.0,
            cam: None,
            exposure: None,
            ..t
        };
        let _scope = (s != t.t).then(|| Scope::enter(siblings, at));
        points.push(within(siblings, id, at)?);
    }
    let p = spring.follow(&times, &points, rest);
    Some([p[0] + offset[0], p[1] + offset[1], p[2] + offset[2]])
}

#[cfg(test)]
mod tests {
    use super::Spring;
    use crate::eval::ease::{felt_spring, spring};

    fn felt(bounce: f64, duration: f64) -> Spring {
        let (k, z) = felt_spring(bounce, duration).unwrap();
        Spring::of(k, z)
    }

    /// Small steps of the same equation (semi-implicit Euler at 20 kHz), from rest.
    fn integrate(s: &Spring, g: impl Fn(f64) -> f64, until: f64) -> f64 {
        let dt = 1.0 / 20_000.0;
        let (mut x, mut v) = (g(0.0), 0.0);
        let mut t = 0.0;
        while t < until - dt / 2.0 {
            let a = s.w * s.w * (g(t) - x) - 2.0 * s.z * s.w * v;
            v += a * dt;
            x += v * dt;
            t += dt;
        }
        x
    }

    fn line(g: &dyn Fn(f64) -> f64, until: f64, fps: f64) -> (Vec<f64>, Vec<[f64; 3]>) {
        let n = (until * fps).round() as usize;
        let times: Vec<f64> = (0..=n).map(|i| i as f64 / fps).collect();
        let points = times.iter().map(|&t| [g(t), 0.0, 0.0]).collect();
        (times, points)
    }

    #[test]
    fn a_step_lands_as_the_ease_spring_does() {
        // the layer jumps 100 px within one frame at 0: the eye moves as the spring ease does, a frame late at most
        for (bounce, duration) in [(0.0, 0.5), (0.3, 0.8), (0.6, 0.4)] {
            let s = felt(bounce, duration);
            let (k, z) = felt_spring(bounce, duration).unwrap();
            let fps = 240.0;
            let g = |t: f64| if t <= 0.0 { 0.0 } else { 100.0 };
            for until in [0.1, 0.25, 0.5, 1.0] {
                let (times, points) = line(&g, until, fps);
                let got = s.follow(&times, &points, true)[0];
                let want = 100.0 * spring(until - 0.5 / fps, k, z);
                assert!(
                    (got - want).abs() < 1.5,
                    "{bounce} {duration} at {until}: {got} vs {want}"
                );
            }
        }
    }

    #[test]
    fn closed_form_matches_small_steps() {
        for (bounce, duration) in [(0.0, 0.6), (0.4, 0.5), (0.9, 1.0)] {
            let s = felt(bounce, duration);
            let g = |t: f64| 300.0 * (t * 2.0).sin() + 80.0 * t;
            for until in [0.3, 1.0, 2.5] {
                let (times, points) = line(&g, until, 120.0);
                let got = s.follow(&times, &points, true)[0];
                let want = integrate(&s, g, until);
                assert!(
                    (got - want).abs() < 0.5,
                    "{bounce} {duration} at {until}: {got} vs {want}"
                );
            }
        }
        // overdamped (damping ratio above 1, as a stiffness/damping spring may be)
        let s = Spring::of(400.0, 2.5);
        let g = |t: f64| 200.0 * t * t;
        let (times, points) = line(&g, 1.5, 120.0);
        let got = s.follow(&times, &points, true)[0];
        assert!((got - integrate(&s, g, 1.5)).abs() < 0.5);
    }

    #[test]
    fn a_window_that_starts_late_agrees_with_the_whole_life() {
        // a window from steady lag gives what the whole life gives, within a hundredth of a pixel
        let s = felt(0.2, 0.6);
        let g = |t: f64| 500.0 * (t * 0.7).sin() + 30.0 * t;
        let fps = 30.0;
        let (times, points) = line(&g, 12.0, fps);
        let whole = s.follow(&times, &points, true)[0];
        let skip = times.len() - (s.window() * fps).ceil() as usize - 1;
        let late = s.follow(&times[skip..], &points[skip..], false)[0];
        assert!((whole - late).abs() < 0.01, "{whole} vs {late}");
    }

    #[test]
    fn a_steady_layer_keeps_the_eye_on_it_and_a_steady_move_lags_by_its_speed() {
        let s = felt(0.0, 0.5);
        let held = |_: f64| 42.0;
        let (times, points) = line(&held, 3.0, 30.0);
        assert!((s.follow(&times, &points, true)[0] - 42.0).abs() < 1e-9);
        let moving = |t: f64| 120.0 * t;
        let (times, points) = line(&moving, 5.0, 30.0);
        let lag = 2.0 * s.z * 120.0 / s.w;
        assert!((s.follow(&times, &points, true)[0] - (600.0 - lag)).abs() < 1e-3);
    }

    #[test]
    fn windows_are_bounded() {
        assert!(felt(0.0, 0.5).window() < 1.0);
        assert!(felt(0.95, 2.0).window() <= super::MAX_WINDOW);
    }

    fn film(layers: &str) -> crate::format::Output {
        crate::format::compile(&format!(
            r#"export default (<Composition id="film" width={{800}} height={{400}} fps={{30}} duration={{6}}>{layers}</Composition>);"#
        ))
    }

    const CARRIER: &str = r#"<Rect id="carrier" w={40} h={40} x={[{at:0,value:0},{at:1,value:0},{at:2,value:600,ease:"inOut"},{at:4,value:-200}]} y={(t) => 50 * sin(t * 3)} z={[{at:0,value:0},{at:3,value:-300}]} />"#;

    #[test]
    fn the_eye_follows_a_layer_the_same_in_any_order() {
        let r = film(&format!(
            r#"{CARRIER}<Camera id="cam" lens={{600}} follow={{ref("carrier")}} followSpring={{{{ bounce: 0.2, duration: 0.6 }}}} y={{-20}} />"#
        ));
        let c = r.comp.unwrap_or_else(|| panic!("{:?}", r.diagnostics));
        let cam = c.nodes.iter().find(|n| n.id == "cam").unwrap();
        let eye = |f: i64| {
            let at = crate::format::At {
                t: c.time_of(f),
                fps: 30.0,
                size: [800.0, 400.0],
                ..Default::default()
            };
            let _scope = crate::format::Scope::enter(&c.nodes, at);
            crate::format::pose(cam, &c.nodes, at).0
        };
        let played: Vec<_> = (0..180).map(eye).collect();
        for f in (0..180).rev().step_by(7) {
            assert_eq!(eye(f), played[f as usize], "frame {f}");
        }
        // at rest on the carrier at the start, offset by its own y and z (lens: life size)
        let [x, y, z] = played[0];
        assert!(
            x.abs() < 1e-9 && (y + 20.0).abs() < 1e-9 && (z - 600.0).abs() < 1e-9,
            "{:?}",
            played[0]
        );
        // still before 1 s, lagging behind while the carrier moves, and past it (a bounce) after it stops at 2 s
        assert!(played[29][0].abs() < 1e-9);
        assert!(
            played[45][0] > 0.0 && played[45][0] < 300.0,
            "{:?}",
            played[45]
        );
        assert!(played[66].iter().all(|v| v.is_finite()));
        // the move is smooth: no jump between frames larger than the carrier's own fastest step
        for w in played.windows(2) {
            assert!((w[1][0] - w[0][0]).abs() < 45.0, "{:?}", w);
        }
    }

    #[test]
    fn follow_is_checked_where_it_is_written() {
        let codes = |src: &str| -> Vec<String> {
            film(src)
                .diagnostics
                .iter()
                .map(|d| d.code.to_string())
                .collect()
        };
        assert!(
            codes(r#"<Rect id="a" w={10} h={10}/><Camera id="cam" follow={ref("gone")} />"#)
                .contains(&"unknown-ref".to_owned())
        );
        assert!(
            codes(r#"<Camera id="cam" follow={ref("cam")} />"#)
                .contains(&"measure-cycle".to_owned())
        );
        assert!(
            codes(r#"<Null id="rig"/><Rect id="a" w={10} h={10}/><Camera id="cam" parent="rig" follow={ref("a")} />"#)
                .contains(&"camera-follow-conflict".to_owned())
        );
        assert!(
            codes(
                r#"<Rect id="a" w={10} h={10}/><Camera id="cam" orient="path" follow={ref("a")} />"#
            )
            .contains(&"camera-follow-conflict".to_owned())
        );
        // a layer placed by its depth from the cameras, followed by one of them, is a loop
        assert!(
            codes(r#"<Rect id="a" w={10} h={10} x={(t) => depthOf("b")}/><Rect id="b" w={10} h={10}/><Camera id="cam" lens={600} follow={ref("a")} />"#)
                .contains(&"measure-cycle".to_owned())
        );
        assert!(
            codes(r#"<Rect id="a" w={10} h={10}/><Camera id="cam" follow={ref("a")} followSpring={{ bounce: 1.4 }} />"#)
                .contains(&"out-of-range".to_owned())
        );
        assert!(codes(r#"<Rect id="a" w={10} h={10}/><Camera id="cam" followSpring="{md.sys.motion.spring.expressive.spatial.fast}" />"#).contains(&"follow-spring-unused".to_owned()));
        let ok = film(
            r#"<Group id="g"><Rect id="a" w={10} h={10}/></Group><Camera id="cam" follow={ref("a")} followSpring="{md.sys.motion.spring.expressive.spatial.default}" />"#,
        );
        assert!(ok.comp.is_some(), "{:?}", ok.diagnostics);
    }
}
