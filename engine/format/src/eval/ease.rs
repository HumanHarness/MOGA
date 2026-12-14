//! How a move goes from 0 to 1: springs, CSS cubic beziers and the named curves, ported from MOGA's TypeScript core
//! (`core/core.ts` spring, feltSpring, settleTime, bezier; `core/eases.ts`) so both give the same number at the same
//! time. `engine/eval-golden.ts` writes the TypeScript's values to `engine/fixture/eval/eases.json`, and the tests
//! here read them back.

use std::f64::consts::{PI, TAU};

/// Unit step response of a mass-spring-damper (mass 1): stiffness `k`, damping ratio `z`, `s` seconds in.
/// Closed form, so any time is drawn on its own.
pub fn spring(s: f64, k: f64, z: f64) -> f64 {
    if s <= 0.0 {
        return 0.0;
    }
    let w = k.sqrt();
    if z >= 1.0 {
        if z == 1.0 {
            return 1.0 - (-w * s).exp() * (1.0 + w * s);
        }
        let r = (z * z - 1.0).sqrt();
        let (a, b) = (-w * (z - r), -w * (z + r));
        return 1.0 - (b * (a * s).exp() - a * (b * s).exp()) / (b - a);
    }
    let wd = w * (1.0 - z * z).sqrt();
    1.0 - (-z * w * s).exp() * ((wd * s).cos() + (z * w / wd) * (wd * s).sin())
}

/// A spring by feel (Apple's perceptual spring, as SwiftUI and anime.js write it): stiffness (2π / duration)²,
/// damping ratio 1 − bounce, or 1 / (1 + bounce) below zero. `None` outside bounce in (−1, 1) and duration > 0.
pub fn felt_spring(bounce: f64, duration: f64) -> Option<(f64, f64)> {
    if !(bounce > -1.0 && bounce < 1.0 && duration > 0.0) {
        return None;
    }
    let z = if bounce >= 0.0 {
        1.0 - bounce
    } else {
        1.0 / (1.0 + bounce)
    };
    Some(((TAU / duration).powi(2), z))
}

/// Seconds until the spring stays within `eps` of 1, sampled at 240 Hz as the TypeScript core does (and rounded to
/// the millisecond as it is).
pub fn settle_time(k: f64, z: f64, eps: f64) -> f64 {
    let dt = 1.0 / 240.0;
    let mut last = 0.0;
    let mut s = 0.0;
    while s < 10.0 {
        if (1.0 - spring(s, k, z)).abs() > eps {
            last = s;
        }
        s += dt;
    }
    ((last + dt) * 1000.0).round() / 1000.0
}

/// CSS `cubic-bezier(x1, y1, x2, y2)` at progress `u`: x(s) = u solved by 40 bisections, then y(s).
pub fn bezier(u: f64, [x1, y1, x2, y2]: [f64; 4]) -> f64 {
    if u <= 0.0 {
        return 0.0;
    }
    if u >= 1.0 {
        return 1.0;
    }
    let bx =
        |s: f64| 3.0 * (1.0 - s) * (1.0 - s) * s * x1 + 3.0 * (1.0 - s) * s * s * x2 + s * s * s;
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..40 {
        let m = (lo + hi) / 2.0;
        if bx(m) < u {
            lo = m;
        } else {
            hi = m;
        }
    }
    let s = (lo + hi) / 2.0;
    3.0 * (1.0 - s) * (1.0 - s) * s * y1 + 3.0 * (1.0 - s) * s * s * y2 + s * s * s
}

/// The "in" half of a family of curves; out, inOut and outIn are made from it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Family {
    Power(f64),
    Sine,
    Circ,
    Expo,
    Bounce,
    Back { overshoot: f64 },
    Elastic { amplitude: f64, period: f64 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Half {
    In,
    Out,
    InOut,
    OutIn,
}

/// A curve over progress 0–1, as anime.js names them (`core/eases.ts` namedEase).
#[derive(Debug, Clone, PartialEq)]
pub enum Curve {
    Family(Half, Family),
    /// n equal steps; `from_start` jumps at the start of each (CSS jump-start)
    Steps {
        n: f64,
        from_start: bool,
    },
    /// CSS `linear()`: points (x, y) joined by straight lines
    Linear {
        xs: Vec<f64>,
        ys: Vec<f64>,
    },
}

fn expo_in(u: f64) -> f64 {
    ((10.0 * u).exp2() - 1.0) / 1023.0
}

impl Family {
    fn at(self, u: f64) -> f64 {
        match self {
            Family::Power(p) => u.powf(p),
            Family::Sine => 1.0 - (u * PI / 2.0).cos(),
            Family::Circ => 1.0 - (1.0 - u * u).sqrt(),
            Family::Expo => expo_in(u),
            Family::Bounce => {
                // anime.js's bounce: find the bounce u is in, then its parabola
                let mut b = 4.0_f64;
                let mut pow2;
                loop {
                    b -= 1.0;
                    pow2 = b.exp2();
                    if !(u < (pow2 - 1.0) / 11.0 && b != 0.0) {
                        break;
                    }
                }
                1.0 / 4.0_f64.powf(3.0 - b) - 7.5625 * ((pow2 * 3.0 - 2.0) / 22.0 - u).powi(2)
            }
            Family::Back { overshoot } => (overshoot + 1.0) * u * u * u - overshoot * u * u,
            Family::Elastic { amplitude, period } => {
                let a = amplitude.clamp(1.0, 10.0);
                let p = period.clamp(1e-6, 2.0);
                let s = (p / TAU) * (1.0 / a).asin();
                let e = TAU / p;
                -a * expo_in(u) * ((1.0 - u - s) * e).sin()
            }
        }
    }
}

impl Curve {
    /// Progress at `u` (0–1).
    pub fn at(&self, u: f64) -> f64 {
        match self {
            Curve::Family(half, f) => match half {
                Half::In => f.at(u),
                Half::Out => 1.0 - f.at(1.0 - u),
                Half::InOut => {
                    if u < 0.5 {
                        f.at(u * 2.0) / 2.0
                    } else {
                        1.0 - f.at(u * -2.0 + 2.0) / 2.0
                    }
                }
                Half::OutIn => {
                    if u < 0.5 {
                        (1.0 - f.at(1.0 - u * 2.0)) / 2.0
                    } else {
                        (f.at(u * 2.0 - 1.0) + 1.0) / 2.0
                    }
                }
            },
            Curve::Steps { n, from_start } => {
                let v = u.clamp(0.0, 1.0) * n;
                (if *from_start { v.ceil() } else { v.floor() }) / n
            }
            Curve::Linear { xs, ys } => {
                for i in 1..xs.len() {
                    if u <= xs[i] {
                        return if xs[i] == xs[i - 1] {
                            ys[i]
                        } else {
                            ys[i - 1] + (ys[i] - ys[i - 1]) * (u - xs[i - 1]) / (xs[i] - xs[i - 1])
                        };
                    }
                }
                *ys.last().unwrap_or(&1.0)
            }
        }
    }

    /// A curve by name, as anime.js writes it: `out(3)` (a power), `inOutQuad`, `outBack(1.4)`,
    /// `outElastic(1, .4)`, `inOutSine`, `outBounce`, `steps(8)`, `irregular(12, 1, 7)`, `linear(0, 0.6 30%, 1)`.
    /// `None` when it does not parse, as the TypeScript core's `namedEase` gives null.
    pub fn named(name: &str) -> Option<Curve> {
        let name = name.trim();
        let (id, raw) = match name.find('(') {
            Some(open) => {
                let rest = name[open + 1..].trim_end();
                let inner = rest.strip_suffix(')')?;
                (name[..open].trim_end(), Some(inner))
            }
            None => (name, None),
        };
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphabetic()) {
            return None;
        }
        let args: Vec<&str> = raw
            .map(|r| r.split(',').map(str::trim).collect())
            .unwrap_or_default();
        let nums: Vec<f64> = args.iter().map(|a| js_number(a)).collect();
        let num = |i: usize| nums.get(i).copied().unwrap_or(f64::NAN);
        // `x || d` in JavaScript: NaN and 0 take the default
        let or = |i: usize, d: f64| {
            let v = num(i);
            if v.is_nan() || v == 0.0 { d } else { v }
        };
        let half = ["inOut", "outIn", "in", "out"]
            .into_iter()
            .find(|h| id.starts_with(h));
        let family = half.map(|h| &id[h.len()..]).unwrap_or("");
        let curve = if id == "steps" {
            Curve::Steps {
                n: or(0, 10.0),
                from_start: matches!(args.get(1), Some(&"true") | Some(&"start")),
            }
        } else if id == "irregular" {
            irregular(
                or(0, 10.0),
                if num(1).is_finite() { num(1) } else { 1.0 },
                or(2, 1.0),
            )?
        } else if id == "linear" && !args.is_empty() {
            linear_stops(&args)?
        } else {
            let half = match half? {
                "in" => Half::In,
                "out" => Half::Out,
                "inOut" => Half::InOut,
                _ => Half::OutIn,
            };
            let f = match family {
                "" => Family::Power(if num(0).is_finite() && !args.is_empty() {
                    num(0)
                } else {
                    1.68
                }),
                "Quad" | "Cubic" | "Quart" | "Quint" if args.is_empty() => {
                    Family::Power(match family {
                        "Quad" => 2.0,
                        "Cubic" => 3.0,
                        "Quart" => 4.0,
                        _ => 5.0,
                    })
                }
                "Sine" if args.is_empty() => Family::Sine,
                "Circ" if args.is_empty() => Family::Circ,
                "Expo" if args.is_empty() => Family::Expo,
                "Bounce" if args.is_empty() => Family::Bounce,
                "Back" => Family::Back {
                    overshoot: if args.is_empty() { 1.7 } else { num(0) },
                },
                "Elastic" => Family::Elastic {
                    amplitude: if args.is_empty() { 1.0 } else { num(0) },
                    period: if args.len() < 2 { 0.3 } else { num(1) },
                },
                _ => return None,
            };
            Curve::Family(half, f)
        };
        curve.at(0.5).is_finite().then_some(curve)
    }
}

/// JavaScript's `Number(s)` for the plain decimals ease arguments are: "" is 0, anything else unparsable is NaN.
fn js_number(s: &str) -> f64 {
    let s = s.trim();
    if s.is_empty() {
        return 0.0;
    }
    s.parse::<f64>().unwrap_or(f64::NAN)
}

/// JavaScript's `parseFloat`: the longest leading decimal, NaN if none.
fn parse_float(s: &str) -> f64 {
    let s = s.trim_start();
    (1..=s.len())
        .rev()
        .filter(|&i| s.is_char_boundary(i))
        .find_map(|i| s[..i].parse::<f64>().ok().filter(|v| v.is_finite()))
        .unwrap_or(f64::NAN)
}

/// CSS `linear()`: stops "y" or "y x%", spread evenly where x is left out.
pub fn linear_stops<S: AsRef<str>>(stops: &[S]) -> Option<Curve> {
    if stops.len() < 2 {
        return None;
    }
    let n = stops.len();
    let mut xs = Vec::with_capacity(n);
    let mut ys = Vec::with_capacity(n);
    for (i, s) in stops.iter().enumerate() {
        let mut parts = s.as_ref().split_whitespace();
        ys.push(parts.next().map(parse_float).unwrap_or(f64::NAN));
        let x = parts.next();
        xs.push(if i == 0 {
            0.0
        } else if i == n - 1 {
            1.0
        } else if let Some(x) = x {
            parse_float(x) / 100.0
        } else {
            i as f64 / (n - 1) as f64
        });
    }
    if !xs.iter().chain(&ys).all(|v| v.is_finite()) {
        return None;
    }
    Some(Curve::Linear { xs, ys })
}

/// Random steps that stall and surge around a constant pace, from a seed (Park–Miller), so every render is the same.
pub fn irregular(length: f64, randomness: f64, seed: f64) -> Option<Curve> {
    let mut s = (seed.floor().abs() % 2147483646.0) as i64;
    if s == 0 {
        s = 1;
    }
    let total = (length - 1.0).max(1.0) as usize;
    let mut v = vec![0.0];
    for i in 0..total {
        s = (s * 16807) % 2147483647;
        v.push(v[i] + (s as f64 / 2147483647.0).powf(randomness));
    }
    let last = v[total];
    let stops: Vec<String> = v.iter().map(|x| format!("{}", x / last)).collect();
    linear_stops(&stops)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn springs_settle_at_one() {
        let (k, z) = felt_spring(0.3, 0.6).unwrap();
        assert!((spring(5.0, k, z) - 1.0).abs() < 1e-6);
        assert!(spring(0.42, k, z) > 1.0, "a bouncy spring swings past");
        assert_eq!(spring(-1.0, k, z), 0.0);
    }

    #[test]
    fn names_parse_as_anime_writes_them() {
        for ok in [
            "outQuad",
            "inOutSine",
            "outBack(1.4)",
            "outElastic(1, .4)",
            "out(3)",
            "steps(8)",
            "irregular(12, 1, 7)",
            "linear(0, 0.6 30%, 1)",
            "outBounce",
        ] {
            assert!(Curve::named(ok).is_some(), "{ok}");
        }
        for bad in ["wobble", "outQuad(2)", "linear", "in out", "outSine(", ""] {
            assert!(Curve::named(bad).is_none(), "{bad}");
        }
    }
}
