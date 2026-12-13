//! The TypeScript core's numbers (`engine/eval-golden.ts` → `engine/fixture/eval/eases.json`) given back by Rust,
//! and the source format's own sampling given back by [`super::keys`] before `format.rs` switches over to it.

use super::ease::{Curve, bezier, felt_spring, settle_time, spring};
use super::keys::{Ease, Key, sample};
use serde::Deserialize;

/// V8's and Rust's `exp`, `sin` and `pow` may differ in the last bit; nothing a frame shows does.
const TOLERANCE: f64 = 1e-9;

#[derive(Deserialize)]
struct Golden {
    seconds: Vec<f64>,
    unit: Vec<f64>,
    springs: Vec<SpringToken>,
    felt: Vec<Felt>,
    beziers: Vec<Bez>,
    named: Vec<Named>,
}
#[derive(Deserialize)]
struct SpringToken {
    name: String,
    k: f64,
    z: f64,
    settle: f64,
    values: Vec<f64>,
}
#[derive(Deserialize)]
struct Felt {
    bounce: f64,
    dur: f64,
    k: f64,
    z: f64,
    values: Vec<f64>,
}
#[derive(Deserialize)]
struct Bez {
    name: String,
    p: [f64; 4],
    values: Vec<f64>,
}
#[derive(Deserialize)]
struct Named {
    name: String,
    values: Option<Vec<f64>>,
}

fn golden() -> Golden {
    serde_json::from_str(include_str!("../../../fixture/eval/eases.json")).expect("eases.json")
}

fn close(what: &str, got: f64, want: f64) {
    assert!(
        (got - want).abs() <= TOLERANCE * want.abs().max(1.0),
        "{what}: rust {got}, typescript {want}"
    );
}

#[test]
fn spring_tokens_match_the_typescript_core() {
    let g = golden();
    assert!(g.springs.len() >= 12);
    for s in &g.springs {
        for (t, want) in g.seconds.iter().zip(&s.values) {
            close(&format!("{} at {t}", s.name), spring(*t, s.k, s.z), *want);
        }
        assert_eq!(settle_time(s.k, s.z, 0.001), s.settle, "{} settles", s.name);
    }
}

#[test]
fn felt_springs_match_the_typescript_core() {
    for f in golden().felt {
        let (k, z) = felt_spring(f.bounce, f.dur).unwrap();
        close("stiffness", k, f.k);
        close("damping", z, f.z);
        for (t, want) in golden().seconds.iter().zip(&f.values) {
            close(
                &format!("bounce {} dur {} at {t}", f.bounce, f.dur),
                spring(*t, k, z),
                *want,
            );
        }
    }
}

#[test]
fn beziers_match_the_typescript_core() {
    let g = golden();
    for b in &g.beziers {
        for (u, want) in g.unit.iter().zip(&b.values) {
            close(&format!("{} at {u}", b.name), bezier(*u, b.p), *want);
        }
    }
}

#[test]
fn named_curves_match_the_typescript_core() {
    let g = golden();
    let unit: Vec<f64> = g
        .unit
        .iter()
        .copied()
        .filter(|u| (0.0..=1.0).contains(u))
        .collect();
    for n in &g.named {
        let curve = Curve::named(&n.name);
        match (&curve, &n.values) {
            (None, None) => {}
            (Some(_), None) => panic!("{}: rust parses it, typescript does not", n.name),
            (None, Some(_)) => panic!("{}: typescript parses it, rust does not", n.name),
            (Some(c), Some(values)) => {
                for (u, want) in unit.iter().zip(values) {
                    close(&format!("{} at {u}", n.name), c.at(*u), *want);
                }
            }
        }
    }
}

/// The source format's sampling as it was before it moved here (format.rs until #1042's follow-up), kept as the
/// reference: every ease it had samples the same through [`sample`], so the switch-over changed no frame.
mod before {
    #[derive(Clone, Copy, Debug)]
    pub enum Ease {
        Linear,
        In,
        Out,
        InOut,
        Spring { bounce: f64, duration: f64 },
    }
    pub struct Key {
        pub at: f64,
        pub value: f64,
        pub ease: Ease,
    }
    pub fn sample(keys: &[Key], t: f64) -> f64 {
        let Some(first) = keys.first() else {
            return 0.0;
        };
        if t <= first.at {
            return first.value;
        }
        let i = keys.iter().rposition(|k| k.at <= t).unwrap_or(0);
        let (a, b) = match keys.get(i + 1) {
            Some(b) => (&keys[i], b),
            None if i > 0 && matches!(keys[i].ease, Ease::Spring { .. }) => {
                (&keys[i - 1], &keys[i])
            }
            None => return keys[i].value,
        };
        let span = (b.at - a.at).max(1e-9);
        let u = ((t - a.at) / span).clamp(0.0, 1.0);
        let k = match b.ease {
            Ease::Linear => u,
            Ease::In => u.powi(3),
            Ease::Out => 1.0 - (1.0 - u).powi(3),
            Ease::InOut => {
                if u < 0.5 {
                    4.0 * u * u * u
                } else {
                    1.0 - (-2.0 * u + 2.0).powi(3) / 2.0
                }
            }
            Ease::Spring { bounce, duration } => spring(t - a.at, bounce, duration),
        };
        a.value + (b.value - a.value) * k
    }
    fn spring(t: f64, bounce: f64, duration: f64) -> f64 {
        if t <= 0.0 {
            return 0.0;
        }
        let w = std::f64::consts::TAU / duration;
        let z = (1.0 - bounce).clamp(0.0, 1.0);
        if z >= 1.0 {
            return 1.0 - (-w * t).exp() * (1.0 + w * t);
        }
        let wd = w * (1.0 - z * z).sqrt();
        1.0 - (-z * w * t).exp() * ((wd * t).cos() + (z * w / wd) * (wd * t).sin())
    }
}

#[test]
fn the_source_formats_keys_sample_as_they_did() {
    use before::Ease as F;
    let eases = [
        (F::Linear, Ease::Linear),
        (F::In, Ease::named("in").unwrap()),
        (F::Out, Ease::named("out").unwrap()),
        (F::InOut, Ease::named("inOut").unwrap()),
        (
            F::Spring {
                bounce: 0.3,
                duration: 0.8,
            },
            Ease::felt(0.3, 0.8),
        ),
        (
            F::Spring {
                bounce: 0.0,
                duration: 0.5,
            },
            Ease::felt(0.0, 0.5),
        ),
    ];
    for (fa, ea) in &eases {
        for (fb, eb) in &eases {
            let old = [
                before::Key {
                    at: 0.2,
                    value: -3.0,
                    ease: F::Linear,
                },
                before::Key {
                    at: 0.9,
                    value: 40.0,
                    ease: *fa,
                },
                before::Key {
                    at: 1.6,
                    value: 12.5,
                    ease: *fb,
                },
            ];
            let new = [
                Key::new(0.2, -3.0, Ease::Linear),
                Key::new(0.9, 40.0, ea.clone()),
                Key::new(1.6, 12.5, eb.clone()),
            ];
            for n in 0..=180 {
                let t = n as f64 / 60.0;
                close(
                    &format!("{fa:?} then {fb:?} at {t}"),
                    sample(&new, t),
                    before::sample(&old, t),
                );
            }
        }
    }
}

#[test]
fn motion_tokens_are_m3es() {
    let g = golden();
    for s in &g.springs {
        let token = format!("{{{}}}", s.name);
        assert_eq!(
            Ease::token(&token),
            Some(Ease::Spring { k: s.k, z: s.z }),
            "{token}"
        );
    }
    for b in g.beziers.iter().filter(|b| b.name.starts_with("md.")) {
        let token = format!("{{{}}}", b.name);
        assert_eq!(Ease::token(&token), Some(Ease::CubicBezier(b.p)), "{token}");
    }
    assert_eq!(
        Ease::TOKENS.len(),
        g.springs.len()
            + g.beziers
                .iter()
                .filter(|b| b.name.starts_with("md."))
                .count()
    );
}

/// The colour table is tokens/m3e.json read again: every colour token, in every scheme, light and dark.
#[test]
fn colour_tokens_are_m3es() {
    use super::tokens::{SEEDS, Scheme, Theme, VARIANTS, color, names};
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tokens/m3e.json");
    let tree: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut found = vec![];
    fn walk(v: &serde_json::Value, at: String, out: &mut Vec<(String, serde_json::Value)>) {
        let Some(o) = v.as_object() else { return };
        if o.contains_key("$value") {
            if o["$type"] == "color" {
                out.push((at, v.clone()));
            }
            return;
        }
        for (k, v) in o.iter().filter(|(k, _)| !k.starts_with('$')) {
            walk(
                v,
                if at.is_empty() {
                    k.clone()
                } else {
                    format!("{at}.{k}")
                },
                out,
            );
        }
    }
    walk(&tree, String::new(), &mut found);
    let hex = |v: &serde_json::Value| {
        u32::from_str_radix(v.as_str().unwrap().trim_start_matches('#'), 16).unwrap()
    };
    for (name, t) in &found {
        let modes = &t["$extensions"]["m3e.modes"];
        for (s, seed) in SEEDS.iter().enumerate() {
            for (v, variant) in VARIANTS.iter().enumerate() {
                let scheme = Scheme {
                    seed: s,
                    variant: v,
                };
                let light = modes
                    .get(format!("{seed}/{variant}/light"))
                    .unwrap_or(&t["$value"]);
                let dark = modes
                    .get(format!("{seed}/{variant}/dark"))
                    .or(t["$extensions"].get("dark"))
                    .unwrap_or(light);
                assert_eq!(
                    color(name, scheme, Theme::Light),
                    Some(hex(light)),
                    "{name} {seed}/{variant}/light"
                );
                assert_eq!(
                    color(name, scheme, Theme::Dark),
                    Some(hex(dark)),
                    "{name} {seed}/{variant}/dark"
                );
            }
        }
    }
    assert_eq!(names().count(), found.len());
}

/// The number table is tokens/m3e.json read again: every size in px, duration in seconds and plain number.
#[test]
fn number_tokens_are_m3es() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tokens/m3e.json");
    let tree: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    fn walk(v: &serde_json::Value, at: &str, n: &mut usize) {
        let Some(o) = v.as_object() else { return };
        if let Some(value) = o.get("$value") {
            let px = |v: &serde_json::Value| {
                v.as_f64()
                    .or_else(|| v.as_str()?.strip_suffix("px")?.parse().ok())
            };
            let want = match o["$type"].as_str() {
                Some("dimension") => px(value),
                Some("number") => value.as_f64(),
                Some("duration") => value
                    .as_str()
                    .and_then(|s| s.strip_suffix("ms")?.parse::<f64>().ok())
                    .map(|ms| ms / 1000.0),
                _ => None,
            };
            if let Some(want) = want {
                assert_eq!(super::tokens::number(at), Some(want), "{at}");
                *n += 1;
            }
            return;
        }
        for (k, v) in o.iter().filter(|(k, _)| !k.starts_with('$')) {
            walk(
                v,
                &if at.is_empty() {
                    k.clone()
                } else {
                    format!("{at}.{k}")
                },
                n,
            );
        }
    }
    let mut n = 0;
    walk(&tree, "", &mut n);
    assert!(n > 40, "{n}");
}
