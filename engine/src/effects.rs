//! A sound's own effects (docs/decisions/media.md#sound-effects): the nodes inside an `<Audio>` or a `<Video>`
//! (`<HighPass>`, `<Eq>`, `<Compressor>`…), run in their order on its samples before its volume and fades, at 48 kHz
//! stereo. One chain runs wherever the sound is heard: the engine's mix for an export, the native preview a buffer at a
//! time, and the browser through the engine's wasm build a window at a time, so what is heard while editing is what
//! is exported.
//!
//! Each value is a number or a curve (keyed or worked out, sampled by the track as a volume is: [seconds from the
//! sound's start, value] points joined by straight lines). Filters take their coefficients again only when a value
//! moves, at most every [`BLOCK`] frames.
//!
//! The filters are the second-order sections of Robert Bristow-Johnson's Audio EQ Cookbook (W3C Audio EQ Cookbook
//! note), in transposed direct form II with f64 state. The dynamics (compressor, gate, de-esser) follow a stereo-linked
//! peak level in dB, smoothed with one-pole attack and release, as feed-forward designs do (Giannoulis, Massberg and
//! Reiss, "Digital Dynamic Range Compressor Design", JAES 2012). The limiter is the master's (loudness.rs `Limiter`),
//! true-peak with look-ahead, so a chain with one delays its sound by its look-ahead, which the mix reads ahead for.

use std::f64::consts::{FRAC_1_SQRT_2, PI};

pub use moga_format::sound_effects::{Effect, KINDS, Kind, Level, Param, camel, kind, ring};
use moga_format::sound_effects::{REVERB_COMBS as COMBS, REVERB_SPREAD as SPREAD};

use crate::loudness::Limiter;
use crate::mix::RATE;
use crate::voice::{Echo, PitchShift, RingModulator, distort};

/// How fast a gate's and a de-esser's level falls, ms: slower than a wave's swing, quicker than a word.
const DETECT: f64 = 20.0;

/// Frames between two readings of a moving value.
pub const BLOCK: usize = 32;

/// Seconds a chain runs before the first frame it is asked for, so a filter's ring and a compressor's release are as
/// they would be had it run from the sound's start: a preview window and a seek sound as the whole mix does.
pub const PREROLL: f64 = 1.0;

// ---------------------------------------------------------------------------------------------------------------------
// filters

/// A second-order section's coefficients, normalised by a0.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Coeffs {
    b0: f64,
    b1: f64,
    b2: f64,
    a1: f64,
    a2: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Shape {
    HighPass,
    LowPass,
    Peak,
    LowShelf,
    HighShelf,
    Notch,
}

impl Coeffs {
    /// The cookbook's section of `shape` at `f` Hz, quality `q`, `gain` dB (peak and shelves).
    fn new(shape: Shape, f: f64, q: f64, gain: f64) -> Coeffs {
        let rate = RATE as f64;
        let f = f.clamp(1.0, rate * 0.49);
        let w = 2.0 * PI * f / rate;
        let (sin, cos) = w.sin_cos();
        let q = q.max(1e-3);
        let alpha = sin / (2.0 * q);
        let a = 10f64.powf(gain / 40.0);
        let (b0, b1, b2, a0, a1, a2) = match shape {
            Shape::LowPass => (
                (1.0 - cos) / 2.0,
                1.0 - cos,
                (1.0 - cos) / 2.0,
                1.0 + alpha,
                -2.0 * cos,
                1.0 - alpha,
            ),
            Shape::HighPass => (
                (1.0 + cos) / 2.0,
                -(1.0 + cos),
                (1.0 + cos) / 2.0,
                1.0 + alpha,
                -2.0 * cos,
                1.0 - alpha,
            ),
            Shape::Notch => (1.0, -2.0 * cos, 1.0, 1.0 + alpha, -2.0 * cos, 1.0 - alpha),
            Shape::Peak => (
                1.0 + alpha * a,
                -2.0 * cos,
                1.0 - alpha * a,
                1.0 + alpha / a,
                -2.0 * cos,
                1.0 - alpha / a,
            ),
            Shape::LowShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) - (a - 1.0) * cos + s),
                    2.0 * a * ((a - 1.0) - (a + 1.0) * cos),
                    a * ((a + 1.0) - (a - 1.0) * cos - s),
                    (a + 1.0) + (a - 1.0) * cos + s,
                    -2.0 * ((a - 1.0) + (a + 1.0) * cos),
                    (a + 1.0) + (a - 1.0) * cos - s,
                )
            }
            Shape::HighShelf => {
                let s = 2.0 * a.sqrt() * alpha;
                (
                    a * ((a + 1.0) + (a - 1.0) * cos + s),
                    -2.0 * a * ((a - 1.0) + (a + 1.0) * cos),
                    a * ((a + 1.0) + (a - 1.0) * cos - s),
                    (a + 1.0) - (a - 1.0) * cos + s,
                    2.0 * ((a - 1.0) - (a + 1.0) * cos),
                    (a + 1.0) - (a - 1.0) * cos - s,
                )
            }
        };
        Coeffs {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

/// A second-order section on two channels, transposed direct form II.
#[derive(Clone, Copy, Debug, Default)]
struct Biquad {
    c: Coeffs,
    z: [[f64; 2]; 2],
}

impl Biquad {
    fn frame(&mut self, x: [f64; 2]) -> [f64; 2] {
        let c = self.c;
        let mut y = [0.0; 2];
        for ch in 0..2 {
            let [z1, z2] = &mut self.z[ch];
            let o = c.b0 * x[ch] + *z1;
            *z1 = c.b1 * x[ch] - c.a1 * o + *z2;
            *z2 = c.b2 * x[ch] - c.a2 * o;
            y[ch] = o;
        }
        y
    }
}

/// Butterworth sections' Q for a slope of `n` sections (12 dB/oct each): 2n poles spread evenly.
fn butterworth(n: usize) -> Vec<f64> {
    let poles = 2 * n;
    (0..n)
        .map(|k| 1.0 / (2.0 * (PI * (2 * k + 1) as f64 / (2 * poles) as f64).sin()))
        .collect()
}

// ---------------------------------------------------------------------------------------------------------------------
// dynamics

fn db(x: f64) -> f64 {
    20.0 * x.max(1e-12).log10()
}

fn gain(db: f64) -> f64 {
    10f64.powf(db / 20.0)
}

/// The one-pole coefficient that settles in `ms`.
fn pole(ms: f64) -> f64 {
    (-1.0 / (ms.max(0.01) * 1e-3 * RATE as f64)).exp()
}

/// A peak level that rises in `attack` and falls in `release` (linear, the larger channel): what the dynamics read,
/// so a wave's own swing is not taken for a change of level.
fn follow(env: &mut f64, x: [f64; 2], attack: f64, release: f64) -> f64 {
    let v = x[0].abs().max(x[1].abs());
    let p = if v > *env { attack } else { release };
    *env = p * *env + (1.0 - p) * v;
    db(*env)
}

/// The compressor's gain change, dB, for a level `x` dB: the static curve with a soft knee.
fn squash(x: f64, threshold: f64, ratio: f64, knee: f64) -> f64 {
    let over = x - threshold;
    let slope = 1.0 / ratio.max(1.0) - 1.0;
    if knee > 0.0 && over.abs() <= knee / 2.0 {
        slope * (over + knee / 2.0).powi(2) / (2.0 * knee)
    } else if over > 0.0 {
        slope * over
    } else {
        0.0
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// the chain

/// One effect running: its state and the values it last took.
enum Running {
    Filter {
        sections: Vec<Biquad>,
        shape: Shape,
        slope: usize,
    },
    Eq {
        section: Biquad,
        shape: Shape,
    },
    Compressor {
        env: f64,
    },
    Gate {
        env: f64,
        gain: f64,
        held: usize,
    },
    DeEsser {
        band: Biquad,
        shelf: Biquad,
        env: f64,
        cut: f64,
    },
    DeHum {
        notches: Vec<Biquad>,
    },
    Limiter(Box<Limiter>),
    Reverb(Box<Reverb>),
    PitchShift(Box<PitchShift>),
    RingModulator(RingModulator),
    Echo(Echo),
    Distortion,
}

struct Stage {
    effect: Effect,
    run: Running,
    moves: bool,
}

/// A sound's effects, run in order a frame at a time.
pub struct Chain {
    stages: Vec<Stage>,
    /// frames since the sound's start the next frame is
    k: i64,
}

impl Chain {
    /// The chain of `effects`; effects of an unknown kind are left out (the format refuses them before).
    pub fn new(effects: &[Effect]) -> Chain {
        let stages = effects
            .iter()
            .filter_map(|e| {
                let k = kind(&e.kind)?;
                let v = |name: &str| value(e, k, name, 0.0);
                let run = match k.tag {
                    "HighPass" | "LowPass" => {
                        let slope = ((v("slope") / 12.0).round() as usize).clamp(1, 4);
                        let shape = if k.tag == "HighPass" {
                            Shape::HighPass
                        } else {
                            Shape::LowPass
                        };
                        Running::Filter {
                            sections: vec![Biquad::default(); slope],
                            shape,
                            slope,
                        }
                    }
                    "Eq" => Running::Eq {
                        section: Biquad::default(),
                        shape: match e.choice.as_deref() {
                            Some("lowShelf") => Shape::LowShelf,
                            Some("highShelf") => Shape::HighShelf,
                            Some("notch") => Shape::Notch,
                            _ => Shape::Peak,
                        },
                    },
                    "Compressor" => Running::Compressor { env: 0.0 },
                    "Gate" => Running::Gate {
                        env: 0.0,
                        gain: 1.0,
                        held: 0,
                    },
                    "DeEsser" => Running::DeEsser {
                        band: Biquad::default(),
                        shelf: Biquad {
                            c: Coeffs::new(Shape::HighShelf, v("frequency"), FRAC_1_SQRT_2, 0.0),
                            z: Default::default(),
                        },
                        env: 0.0,
                        cut: 0.0,
                    },
                    "DeHum" => {
                        let (f, q) = (v("frequency"), v("q"));
                        let n = v("harmonics").round().clamp(1.0, 8.0) as usize;
                        let notches = (1..=n)
                            .filter(|h| f * (*h as f64) < RATE as f64 * 0.45)
                            .map(|h| Biquad {
                                c: Coeffs::new(Shape::Notch, f * h as f64, q, 0.0),
                                z: Default::default(),
                            })
                            .collect();
                        Running::DeHum { notches }
                    }
                    "Limiter" => Running::Limiter(Box::new(Limiter::new(
                        v("ceiling"),
                        crate::loudness::LOOKAHEAD,
                        v("release"),
                    ))),
                    "Reverb" => Running::Reverb(Box::new(Reverb::new(v("predelay")))),
                    "PitchShift" => Running::PitchShift(Box::new(PitchShift::new())),
                    "RingModulator" => Running::RingModulator(RingModulator::new()),
                    "Echo" => Running::Echo(Echo::new(v("time"))),
                    "Distortion" => Running::Distortion,
                    // the noise is taken out of the whole file before it is mixed (ops/denoise.ts): what reaches the
                    // chain is already the denoised sound
                    _ => return None,
                };
                Some(Stage {
                    moves: e.values.values().any(Level::moves),
                    effect: e.clone(),
                    run,
                })
            })
            .collect();
        let mut c = Chain { stages, k: 0 };
        c.tune(0.0);
        c
    }

    /// Frames its output lags its input: a limiter's look-ahead.
    pub fn delay(&self) -> usize {
        self.stages
            .iter()
            .map(|s| match &s.run {
                Running::Limiter(l) => l.delay(),
                _ => 0,
            })
            .sum()
    }

    /// Seconds it is run before the first frame heard where it starts from silence: [`preroll`] of its effects.
    pub fn preroll(&self) -> f64 {
        let effects: Vec<Effect> = self.stages.iter().map(|s| s.effect.clone()).collect();
        preroll(&effects)
    }

    pub fn is_empty(&self) -> bool {
        self.stages.is_empty()
    }

    /// Bytes of sound its effects hold: a room's delay lines, an echo's, a pitch shift's.
    pub fn held(&self) -> usize {
        self.stages
            .iter()
            .map(|s| match &s.run {
                Running::Reverb(r) => r.held(),
                Running::PitchShift(p) => p.held(),
                Running::Echo(e) => e.held(),
                _ => 0,
            })
            .sum()
    }

    /// Starts again at frame `k` of the sound (silent state), as a seek does.
    pub fn restart(&mut self, k: i64) {
        let effects: Vec<Effect> = self.stages.iter().map(|s| s.effect.clone()).collect();
        *self = Chain::new(&effects);
        self.k = k;
        self.tune(k as f64 / RATE as f64);
    }

    /// Frame `k` of the sound is next.
    pub fn at(&self) -> i64 {
        self.k
    }

    /// Takes each filter's coefficients for the values at `t` seconds of the sound.
    fn tune(&mut self, t: f64) {
        for s in &mut self.stages {
            let k = kind(&s.effect.kind).expect("a known kind");
            let e = &s.effect;
            let v = |name: &str| value(e, k, name, t);
            match &mut s.run {
                Running::Filter {
                    sections,
                    shape,
                    slope,
                } => {
                    for (b, q) in sections.iter_mut().zip(butterworth(*slope)) {
                        b.c = Coeffs::new(*shape, v("frequency"), q, 0.0);
                    }
                }
                Running::Eq { section, shape } => {
                    section.c = Coeffs::new(*shape, v("frequency"), v("q"), v("gain"))
                }
                Running::DeEsser { band, .. } => {
                    band.c = Coeffs::new(Shape::HighPass, v("frequency"), FRAC_1_SQRT_2, 0.0)
                }
                _ => {}
            }
        }
    }

    /// The next frame of the sound through every effect.
    pub fn frame(&mut self, x: [f32; 2]) -> [f32; 2] {
        let t = self.k as f64 / RATE as f64;
        let tick = self.k % BLOCK as i64 == 0;
        if tick && self.stages.iter().any(|s| s.moves) {
            self.tune(t);
        }
        self.k += 1;
        let mut y = [x[0] as f64, x[1] as f64];
        for s in &mut self.stages {
            let k = kind(&s.effect.kind).expect("a known kind");
            let e = &s.effect;
            let v = |name: &str| value(e, k, name, t);
            y = match &mut s.run {
                Running::Filter { sections, .. } => sections.iter_mut().fold(y, |y, b| b.frame(y)),
                Running::Eq { section, .. } => section.frame(y),
                Running::DeHum { notches } => notches.iter_mut().fold(y, |y, b| b.frame(y)),
                Running::Compressor { env } => {
                    let level = follow(env, y, pole(v("attack")), pole(v("release")));
                    let g =
                        gain(squash(level, v("threshold"), v("ratio"), v("knee")) + v("makeup"));
                    [y[0] * g, y[1] * g]
                }
                Running::Gate { env, gain: g, held } => {
                    // its level read quickly, so a word's start opens it; its own attack and release shape the gain
                    let open = follow(env, y, pole(0.1), pole(DETECT)) >= v("threshold");
                    let want = if open {
                        *held = (v("hold") * 1e-3 * RATE as f64) as usize;
                        1.0
                    } else if *held > 0 {
                        *held -= 1;
                        1.0
                    } else {
                        gain(-v("range"))
                    };
                    let p = if want > *g {
                        pole(v("attack"))
                    } else {
                        pole(v("release"))
                    };
                    *g = p * *g + (1.0 - p) * want;
                    [y[0] * *g, y[1] * *g]
                }
                Running::DeEsser {
                    band,
                    shelf,
                    env,
                    cut,
                } => {
                    // an s is short: read in half a millisecond, let go in DETECT
                    let level = follow(env, band.frame(y), pole(0.5), pole(DETECT));
                    let reduction = -(level - v("threshold")).clamp(0.0, v("range"));
                    // a high shelf turned down by the reduction (a dynamic EQ), its coefficients taken again each
                    // block it moves by a tenth of a dB
                    if tick && (reduction - *cut).abs() > 0.1 {
                        *cut = reduction;
                        shelf.c =
                            Coeffs::new(Shape::HighShelf, v("frequency"), FRAC_1_SQRT_2, reduction);
                    }
                    shelf.frame(y)
                }
                Running::Limiter(l) => {
                    let o = l.frame([y[0] as f32, y[1] as f32]);
                    [o[0] as f64, o[1] as f64]
                }
                Running::Reverb(r) => r.frame(
                    y,
                    v("size") / 100.0,
                    v("damping") / 100.0,
                    v("width") / 100.0,
                    v("mix") / 100.0,
                ),
                Running::PitchShift(p) => p.frame(y, v("semitones"), v("mix") / 100.0),
                Running::RingModulator(r) => r.frame(y, v("frequency"), v("mix") / 100.0),
                Running::Echo(d) => d.frame(y, v("feedback") / 100.0, v("mix") / 100.0),
                Running::Distortion => distort(y, v("drive"), v("output"), v("mix") / 100.0),
            };
        }
        [y[0] as f32, y[1] as f32]
    }
}

/// Freeverb's tuning (Jezar at Dreampoint, 2000, public domain): eight feedback combs in parallel, each with a one-pole
/// low-pass in its loop (the damping), into four all-passes in series, per channel, the right channel's delays 23
/// samples longer so the two sides differ (the combs' lengths are the format's, which reads how long a room rings from
/// them). The lengths are its 44.1 kHz ones taken to 48 kHz.
const PASSES: [usize; 4] = [556, 441, 341, 225];
const INPUT: f64 = 0.015;
const WET: f64 = 3.0;

struct Line {
    buf: Vec<f64>,
    i: usize,
    store: f64,
}

impl Line {
    fn new(len: usize) -> Line {
        Line {
            buf: vec![0.0; (len * RATE as usize).div_ceil(44_100).max(1)],
            i: 0,
            store: 0.0,
        }
    }

    fn comb(&mut self, x: f64, feedback: f64, damp: f64) -> f64 {
        let out = self.buf[self.i];
        self.store = out * (1.0 - damp) + self.store * damp;
        self.buf[self.i] = x + self.store * feedback;
        self.i = (self.i + 1) % self.buf.len();
        out
    }

    fn pass(&mut self, x: f64) -> f64 {
        let b = self.buf[self.i];
        self.buf[self.i] = x + b * 0.5;
        self.i = (self.i + 1) % self.buf.len();
        b - x
    }
}

pub(crate) struct Reverb {
    combs: [Vec<Line>; 2],
    passes: [Vec<Line>; 2],
    pre: Vec<f64>,
    at: usize,
}

impl Reverb {
    fn new(predelay: f64) -> Reverb {
        let side = |extra: usize, lens: &[usize]| {
            lens.iter()
                .map(|n| Line::new(n + extra))
                .collect::<Vec<_>>()
        };
        Reverb {
            combs: [side(0, &COMBS), side(SPREAD, &COMBS)],
            passes: [side(0, &PASSES), side(SPREAD, &PASSES)],
            pre: vec![0.0; ((predelay * 1e-3 * RATE as f64) as usize).max(1)],
            at: 0,
        }
    }

    fn held(&self) -> usize {
        let lines = self.combs.iter().chain(&self.passes).flatten();
        (lines.map(|l| l.buf.len()).sum::<usize>() + self.pre.len()) * size_of::<f64>()
    }

    /// A frame through the room: the dry sound and `mix` of the reverberated one, `size` and `damping` from 0 to 1.
    fn frame(&mut self, y: [f64; 2], size: f64, damping: f64, width: f64, mix: f64) -> [f64; 2] {
        let input = self.pre[self.at];
        self.pre[self.at] = (y[0] + y[1]) * INPUT;
        self.at = (self.at + 1) % self.pre.len();
        let (feedback, damp) = (0.7 + 0.28 * size, 0.4 * damping);
        let mut out = [0.0; 2];
        for (c, o) in out.iter_mut().enumerate() {
            let mut s: f64 = self.combs[c]
                .iter_mut()
                .map(|l| l.comb(input, feedback, damp))
                .sum();
            for l in &mut self.passes[c] {
                s = l.pass(s);
            }
            *o = s;
        }
        let (w1, w2) = (WET * (width / 2.0 + 0.5), WET * (1.0 - width) / 2.0);
        [
            y[0] * (1.0 - mix) + (out[0] * w1 + out[1] * w2) * mix,
            y[1] * (1.0 - mix) + (out[1] * w1 + out[0] * w2) * mix,
        ]
    }
}

/// What a sound's first effect asks to be taken out of its whole file before it is mixed, as the stage server's
/// `/sound` names it (`denoise=<model>:<reduce>`, ops/denoise.ts): a `<Denoise>`'s model and most dB.
pub fn denoise_param(effects: &[Effect]) -> Option<String> {
    let e = effects.first().filter(|e| e.kind == "denoise")?;
    let k = kind(&e.kind)?;
    Some(format!(
        "{}:{}",
        e.choice.as_deref().unwrap_or("deepFilterNet3"),
        value(e, k, "reduce", 0.0)
    ))
}

/// Seconds a chain of `effects` started from silence is run before the first frame heard, so what it holds then (a
/// filter's ring, a compressor's release, a room's tail) is as running the whole sound leaves it: [`PREROLL`], or as
/// long as its largest room rings ([`ring`]).
pub fn preroll(effects: &[Effect]) -> f64 {
    ring(effects).max(PREROLL)
}

/// An effect's value `name` at `t`, its default when not written, kept in its range.
fn value(e: &Effect, k: &Kind, name: &str, t: f64) -> f64 {
    let p = k.params.iter().find(|p| p.id == name);
    let v = e
        .values
        .get(name)
        .map_or_else(|| p.map_or(0.0, |p| p.default_value), |l| l.at(t));
    p.map_or(v, |p| v.clamp(p.min_value, p.max_value))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn effect(kind: &str, values: &[(&str, f64)]) -> Effect {
        Effect {
            kind: kind.into(),
            values: values
                .iter()
                .map(|(k, v)| (k.to_string(), Level::Still(*v)))
                .collect(),
            choice: None,
        }
    }

    /// `seconds` of a sine at `f` Hz and `amp` on both channels.
    fn sine(f: f64, amp: f64, seconds: f64) -> Vec<[f32; 2]> {
        (0..(seconds * RATE as f64) as usize)
            .map(|i| {
                let v = (amp * (2.0 * PI * f * i as f64 / RATE as f64).sin()) as f32;
                [v, v]
            })
            .collect()
    }

    fn run(chain: &mut Chain, x: &[[f32; 2]]) -> Vec<[f32; 2]> {
        x.iter().map(|f| chain.frame(*f)).collect()
    }

    /// The peak of the last half, dB.
    fn settled(y: &[[f32; 2]]) -> f64 {
        db(y[y.len() / 2..]
            .iter()
            .map(|f| f[0].abs() as f64)
            .fold(0.0, f64::max))
    }

    #[test]
    fn a_high_pass_takes_rumble_away_and_leaves_a_voice() {
        let mut c = Chain::new(&[effect("highPass", &[("frequency", 100.0), ("slope", 24.0)])]);
        assert!(settled(&run(&mut c, &sine(30.0, 0.5, 1.0))) < db(0.5) - 20.0);
        let mut c = Chain::new(&[effect("highPass", &[("frequency", 100.0), ("slope", 24.0)])]);
        assert!((settled(&run(&mut c, &sine(1000.0, 0.5, 1.0))) - db(0.5)).abs() < 0.1);
        // at its frequency a Butterworth is 3 dB down
        let mut c = Chain::new(&[effect("highPass", &[("frequency", 100.0)])]);
        assert!((settled(&run(&mut c, &sine(100.0, 0.5, 1.0))) - (db(0.5) - 3.01)).abs() < 0.2);
    }

    #[test]
    fn an_eq_band_raises_its_frequency_by_its_gain_and_little_else() {
        let band = |f: f64| {
            let mut e = effect("eq", &[("frequency", 1000.0), ("gain", 6.0), ("q", 1.0)]);
            e.choice = Some("peak".into());
            settled(&run(&mut Chain::new(&[e]), &sine(f, 0.25, 1.0))) - db(0.25)
        };
        assert!((band(1000.0) - 6.0).abs() < 0.1);
        assert!(band(100.0).abs() < 0.3 && band(10000.0).abs() < 0.3);
        let mut shelf = effect("eq", &[("frequency", 200.0), ("gain", -6.0)]);
        shelf.choice = Some("lowShelf".into());
        assert!(
            (settled(&run(&mut Chain::new(&[shelf]), &sine(40.0, 0.25, 1.0))) - (db(0.25) - 6.0))
                .abs()
                < 0.3
        );
    }

    #[test]
    fn a_compressor_turns_down_what_passes_its_threshold_by_its_ratio() {
        let e = effect(
            "compressor",
            &[("threshold", -20.0), ("ratio", 4.0), ("knee", 0.0)],
        );
        // 0 dBFS peaks, 20 dB over: 15 dB down
        assert!(
            (settled(&run(&mut Chain::new(&[e.clone()]), &sine(1000.0, 1.0, 1.0))) + 15.0).abs()
                < 1.0
        );
        // under the threshold it is left as it is
        assert!(
            (settled(&run(&mut Chain::new(&[e]), &sine(1000.0, 0.05, 1.0))) - db(0.05)).abs() < 0.1
        );
    }

    #[test]
    fn a_gate_closes_on_quiet_and_opens_on_loud() {
        let e = effect(
            "gate",
            &[("threshold", -40.0), ("range", 30.0), ("hold", 0.0)],
        );
        // a one-pole release of 150 ms: settled within a hundredth of a dB after three seconds
        assert!(
            (settled(&run(
                &mut Chain::new(&[e.clone()]),
                &sine(1000.0, 0.003, 3.0)
            )) - (db(0.003) - 30.0))
                .abs()
                < 1.0
        );
        assert!(
            (settled(&run(&mut Chain::new(&[e]), &sine(1000.0, 0.5, 1.0))) - db(0.5)).abs() < 0.5
        );
    }

    #[test]
    fn a_de_esser_turns_down_sibilance_and_leaves_the_voice() {
        let e = effect(
            "deEsser",
            &[("frequency", 5000.0), ("threshold", -30.0), ("range", 10.0)],
        );
        let s = settled(&run(&mut Chain::new(&[e.clone()]), &sine(8000.0, 0.5, 1.0)));
        assert!(s < db(0.5) - 8.0, "{s}");
        let v = settled(&run(&mut Chain::new(&[e]), &sine(300.0, 0.5, 1.0)));
        assert!((v - db(0.5)).abs() < 1.0, "{v}");
    }

    #[test]
    fn de_hum_takes_mains_hum_and_its_harmonics_away() {
        let e = effect("deHum", &[("frequency", 50.0), ("harmonics", 4.0)]);
        for f in [50.0, 100.0, 150.0] {
            assert!(
                settled(&run(&mut Chain::new(&[e.clone()]), &sine(f, 0.5, 2.0))) < db(0.5) - 30.0,
                "{f}"
            );
        }
        assert!(
            (settled(&run(&mut Chain::new(&[e]), &sine(1000.0, 0.5, 1.0))) - db(0.5)).abs() < 0.2
        );
    }

    #[test]
    fn a_limiter_holds_its_ceiling_and_says_how_late_it_is() {
        let c = Chain::new(&[effect("limiter", &[("ceiling", -6.0)])]);
        assert!(c.delay() > 0);
        let mut c = c;
        assert!(settled(&run(&mut c, &sine(997.0, 1.0, 1.0))) <= -6.0 + 0.05);
    }

    #[test]
    fn a_keyed_frequency_moves_the_filter_as_it_plays() {
        let mut e = effect("lowPass", &[]);
        e.values.insert(
            "frequency".into(),
            Level::Curve(vec![(0.0, 20000.0), (1.0, 20000.0), (1.001, 200.0)]),
        );
        let y = run(&mut Chain::new(&[e]), &sine(4000.0, 0.5, 2.0));
        let first = db(y[..RATE as usize / 2]
            .iter()
            .map(|f| f[0].abs() as f64)
            .fold(0.0, f64::max));
        let last = db(y[y.len() * 3 / 4..]
            .iter()
            .map(|f| f[0].abs() as f64)
            .fold(0.0, f64::max));
        assert!(
            (first - db(0.5)).abs() < 0.5 && last < db(0.5) - 30.0,
            "{first} {last}"
        );
    }

    #[test]
    fn every_kind_is_found_by_its_tag_and_by_the_name_the_track_writes() {
        for k in KINDS {
            assert_eq!(kind(k.tag).unwrap().tag, k.tag);
            assert_eq!(kind(&camel(k.tag)).unwrap().tag, k.tag);
            for p in k.params {
                assert!(
                    p.min_value <= p.default_value && p.default_value <= p.max_value,
                    "{} {}",
                    k.tag,
                    p.id
                );
            }
        }
    }

    #[test]
    fn a_room_rings_on_after_a_click_and_mix_nothing_is_the_dry_sound() {
        let click = |n: usize| (0..n).map(|i| if i == 0 { [1.0f32, 1.0] } else { [0.0; 2] });
        let mut wet = Chain::new(&[effect("reverb", &[("size", 70.0), ("mix", 50.0)])]);
        let out: Vec<[f32; 2]> = click(RATE as usize).map(|x| wet.frame(x)).collect();
        let tail = |a: f64, b: f64| {
            out[(a * RATE as f64) as usize..(b * RATE as f64) as usize]
                .iter()
                .map(|f| (f[0] as f64).powi(2))
                .sum::<f64>()
        };
        assert!(tail(0.1, 0.3) > 1e-4, "{}", tail(0.1, 0.3));
        assert!(tail(0.6, 0.8) < tail(0.1, 0.3));
        // the two sides differ, as a room's do
        assert!(
            out[(0.2 * RATE as f64) as usize..]
                .iter()
                .any(|f| (f[0] - f[1]).abs() > 1e-4)
        );
        let mut dry = Chain::new(&[effect("reverb", &[("mix", 0.0)])]);
        for x in click(1000) {
            assert_eq!(dry.frame(x), x);
        }
        // a large room is run from further back than a second
        assert!(preroll(&[effect("reverb", &[("size", 100.0)])]) > 5.0);
        assert_eq!(preroll(&[effect("gate", &[])]), PREROLL);
    }
}
