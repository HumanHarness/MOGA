//! What an expression reads of time (docs/decisions/tsx-expressions.md, tier 1): its parameter's keyframes looped
//! past their ends (`loopOut`, `loopIn`), at another time (`valueAt`), and a curve by name over a progress
//! (`ease(name, s)`). The compiler (`format.rs`) parses the expression and calls these; they keep its one rule: a value
//! depends on `t` and the keyframes only, so any frame is drawn on its own.

use super::ease::{bezier, settle_time, spring};
use super::keys::{Ease, Key, sample};

/// How keyframes repeat past their ends, as After Effects' `loopOut` and `loopIn` name it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Loop {
    /// the looped keys again from their first, jumping back
    Cycle,
    /// forwards, then backwards, then forwards
    PingPong,
    /// again from their first, each time starting where the last one ended
    Offset,
    /// on in a straight line at the speed the end key is reached (or left) at
    Continue,
}

impl Loop {
    /// `"cycle"`, `"pingpong"`, `"offset"` or `"continue"`.
    pub fn named(s: &str) -> Option<Loop> {
        Some(match s {
            "cycle" => Loop::Cycle,
            "pingpong" => Loop::PingPong,
            "offset" => Loop::Offset,
            "continue" => Loop::Continue,
            _ => return None,
        })
    }
    pub const NAMES: [&str; 4] = ["cycle", "pingpong", "offset", "continue"];
}

/// The keys' value at `t`, from the keys alone: `valueAt(t')`. An expression reads its own keyframes at another time
/// this way, never its own expression (that would be state across frames).
pub fn value_at(keys: &[Key], t: f64) -> f64 {
    sample(keys, t)
}

/// A step for the speed at an end key: a frame at 240 fps and then some, small against any segment a person keys.
const H: f64 = 1e-4;

/// `loopOut(mode, segments)`: the keys as they are up to the last one, then the last `segments` segments (0: all of
/// them) repeated as `mode` says.
pub fn loop_out(keys: &[Key], mode: Loop, segments: usize, t: f64) -> f64 {
    let n = keys.len();
    if n < 2 || t <= keys[n - 1].at {
        return sample(keys, t);
    }
    let last = &keys[n - 1];
    let first = &keys[if segments == 0 || segments >= n {
        0
    } else {
        n - 1 - segments
    }];
    let period = last.at - first.at;
    if mode == Loop::Continue || period <= 0.0 {
        let speed = (last.value - sample(keys, last.at - H)) / H;
        return last.value + speed * (t - last.at);
    }
    let since = t - first.at;
    // At a cycle boundary, subtracting the first key can leave the quotient just below
    // an integer (e.g. (0.3 - 0.1) / 0.1). Do not show the previous cycle's last frame.
    let cycles = since / period;
    let nearest = cycles.round();
    // Subtraction loses precision with late starts, and each repeat carries the period's error.
    let error = 4.0 * f64::EPSILON * (t.abs() + nearest * (first.at.abs() + last.at.abs()));
    let (k, phase) = if (since - nearest * period).abs() <= error {
        if nearest == 1.0 {
            return sample(keys, last.at);
        }
        (nearest, 0.0)
    } else {
        let k = cycles.floor();
        (k, since - k * period)
    };
    match mode {
        Loop::Cycle => sample(keys, first.at + phase),
        Loop::PingPong if k as i64 % 2 == 1 => sample(keys, last.at - phase),
        Loop::PingPong => sample(keys, first.at + phase),
        Loop::Offset => sample(keys, first.at + phase) + k * (last.value - first.value),
        Loop::Continue => unreachable!(),
    }
}

/// `loopIn(mode, segments)`: the keys as they are from the first one on, and before it the first `segments` segments
/// (0: all of them) repeated backwards in time as `mode` says.
pub fn loop_in(keys: &[Key], mode: Loop, segments: usize, t: f64) -> f64 {
    let n = keys.len();
    if n < 2 || t >= keys[0].at {
        return sample(keys, t);
    }
    let first = &keys[0];
    let last = &keys[if segments == 0 || segments >= n {
        n - 1
    } else {
        segments
    }];
    let period = last.at - first.at;
    if mode == Loop::Continue || period <= 0.0 {
        let speed = (sample(keys, first.at + H) - first.value) / H;
        return first.value - speed * (first.at - t);
    }
    let before = last.at - t;
    let k = (before / period).floor();
    let phase = before - k * period;
    match mode {
        Loop::Cycle => sample(keys, last.at - phase),
        Loop::PingPong if k as i64 % 2 == 1 => sample(keys, first.at + phase),
        Loop::PingPong => sample(keys, last.at - phase),
        Loop::Offset => sample(keys, last.at - phase) - k * (last.value - first.value),
        Loop::Continue => unreachable!(),
    }
}

/// How far an ease has gone at progress `s` (clamped to 0–1): `ease("out(4)", s)`, `ease(token("spring.bouncy"), s)`.
/// A spring runs over the time it takes to settle, so it has settled at 1 and overshoots on the way. `bezier` has no
/// handles here, so it is None, as is a name that is no ease.
pub fn ease(e: &Ease, s: f64) -> Option<f64> {
    let s = s.clamp(0.0, 1.0);
    Some(match e {
        Ease::Hold => {
            if s >= 1.0 {
                1.0
            } else {
                0.0
            }
        }
        Ease::Linear => s,
        // flat at both ends, as a smooth key between two holds draws
        Ease::Smooth => s * s * (3.0 - 2.0 * s),
        Ease::Bezier => return None,
        Ease::Curve(c) => c.at(s),
        Ease::CubicBezier(p) => bezier(s, *p),
        Ease::Spring { k, z } => {
            if s >= 1.0 {
                1.0
            } else {
                spring(s * settle_time(*k, *z, 1e-3), *k, *z)
            }
        }
    })
}

/// [`ease`] by the name an expression writes: a preset or curve (`"out(4)"`, `"inOutSine"`, `"smooth"`) or an M3
/// motion token (`"{md.sys.motion.spring.expressive.spatial.fast}"`).
pub fn ease_named(name: &str, s: f64) -> Option<f64> {
    let e = Ease::token(name).or_else(|| Ease::named(name))?;
    ease(&e, s)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lin(at: f64, value: f64) -> Key {
        Key::new(at, value, Ease::Linear)
    }

    /// 0 → 10 → 4 over two seconds
    fn keys() -> Vec<Key> {
        vec![lin(0.0, 0.0), lin(1.0, 10.0), lin(2.0, 4.0)]
    }

    #[test]
    fn loop_out_repeats_past_the_last_key() {
        let k = keys();
        let close = |a: f64, b: f64| (a - b).abs() < 1e-6;
        // before the end, the keys as they are
        assert_eq!(loop_out(&k, Loop::Cycle, 0, 1.5), 7.0);
        // cycle: 2.5 is 0.5 again
        assert!(close(loop_out(&k, Loop::Cycle, 0, 2.5), 5.0));
        assert!(close(loop_out(&k, Loop::Cycle, 0, 5.5), 7.0));
        // pingpong: back from the end, then forwards again
        assert!(close(loop_out(&k, Loop::PingPong, 0, 2.5), 7.0));
        assert!(close(loop_out(&k, Loop::PingPong, 0, 3.5), 5.0));
        assert!(close(loop_out(&k, Loop::PingPong, 0, 4.5), 5.0));
        // offset: each repeat starts where the last ended (4 higher each time)
        assert!(close(loop_out(&k, Loop::Offset, 0, 2.5), 9.0));
        assert!(close(loop_out(&k, Loop::Offset, 0, 4.5), 13.0));
        // continue: on at the last segment's speed, -6 a second
        assert!(close(loop_out(&k, Loop::Continue, 0, 3.0), -2.0));
        // the last segment alone: 10 → 4 again
        assert!(close(loop_out(&k, Loop::Cycle, 1, 2.5), 7.0));
        assert!(close(loop_out(&k, Loop::Offset, 1, 3.0), -2.0));
        // one key has nothing to loop
        assert_eq!(loop_out(&k[..1], Loop::Cycle, 0, 5.0), 0.0);
    }

    #[test]
    fn loop_in_repeats_before_the_first_key() {
        let k: Vec<Key> = keys()
            .into_iter()
            .map(|mut k| {
                k.at += 10.0;
                k
            })
            .collect();
        let close = |a: f64, b: f64| (a - b).abs() < 1e-6;
        assert_eq!(loop_in(&k, Loop::Cycle, 0, 10.5), 5.0);
        // cycle: 9.5 is 11.5
        assert!(close(loop_in(&k, Loop::Cycle, 0, 9.5), 7.0));
        // pingpong: 9.5 mirrors 10.5
        assert!(close(loop_in(&k, Loop::PingPong, 0, 9.5), 5.0));
        // offset: one repeat back is 4 lower
        assert!(close(loop_in(&k, Loop::Offset, 0, 9.5), 3.0));
        // continue: back at the first segment's speed, 10 a second
        assert!(close(loop_in(&k, Loop::Continue, 0, 9.0), -10.0));
        // the first segment alone: 0 → 10
        assert!(close(loop_in(&k, Loop::Cycle, 1, 9.5), 5.0));
    }

    #[test]
    fn a_loop_is_seamless_where_the_keys_meet() {
        // a closed cycle (last key back at the first value) loops with no jump
        let k = vec![lin(0.0, 0.0), lin(1.0, 10.0), lin(2.0, 0.0)];
        let mut t = 0.0;
        let mut prev = loop_out(&k, Loop::Cycle, 0, t);
        while t < 8.0 {
            t += 1.0 / 60.0;
            let v = loop_out(&k, Loop::Cycle, 0, t);
            assert!(
                (v - prev).abs() <= 10.0 / 60.0 + 1e-9,
                "{prev} → {v} at {t}"
            );
            prev = v;
        }
    }

    #[test]
    fn value_at_reads_the_keys_alone() {
        assert_eq!(value_at(&keys(), 0.5), 5.0);
        assert_eq!(value_at(&keys(), -1.0), 0.0);
    }

    #[test]
    fn ease_by_name_runs_from_0_to_1() {
        for name in [
            "linear",
            "smooth",
            "out(4)",
            "inOutSine",
            "outBack(1.4)",
            "{md.sys.motion.easing.emphasized}",
            "{md.sys.motion.spring.expressive.spatial.fast}",
        ] {
            assert_eq!(ease_named(name, 0.0), Some(0.0), "{name}");
            assert!(
                (ease_named(name, 1.0).unwrap() - 1.0).abs() < 1e-9,
                "{name}"
            );
            assert_eq!(
                ease_named(name, 2.0),
                ease_named(name, 1.0),
                "{name} clamps"
            );
        }
        // out(4): a quartic out
        assert!((ease_named("out(4)", 0.5).unwrap() - (1.0 - 0.5f64.powi(4))).abs() < 1e-9);
        // a bouncy spring overshoots on its way
        let bouncy = Ease::felt(0.5, 0.6);
        assert!((0..100).any(|i| ease(&bouncy, i as f64 / 100.0).unwrap() > 1.0));
        assert_eq!(ease_named("bezier", 0.5), None);
        assert_eq!(ease_named("wobble", 0.5), None);
        assert_eq!(Loop::named("pingpong"), Some(Loop::PingPong));
        assert_eq!(Loop::named("ping-pong"), None);
    }
}
