//! The effects a sound may hold (docs/decisions/media.md#sound-effects): each kind's tag and the values it takes, with
//! their names, ranges, units and defaults in the fields of a Web Audio Modules parameter descriptor, so an agent and
//! a panel read them as plugin hosts do (nothing depends on WAM itself). The format checks an effect node's values
//! against these ([`crate::format`]), the track writes each sound's effects as [`Effect`]s ([`crate::sounds`]), and the
//! engine runs them (engine/src/effects.rs).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// A value of an effect: still, or [seconds from the sound's start, value] points joined by straight lines.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Level {
    Still(f64),
    Curve(Vec<(f64, f64)>),
}

impl Level {
    pub fn at(&self, t: f64) -> f64 {
        match self {
            Level::Still(v) => *v,
            Level::Curve(p) => along(p, t),
        }
    }

    pub fn moves(&self) -> bool {
        matches!(self, Level::Curve(p) if p.len() > 1)
    }
}

fn along(p: &[(f64, f64)], t: f64) -> f64 {
    match p {
        [] => 0.0,
        [only] => only.1,
        _ => {
            let k = p.partition_point(|q| q.0 <= t);
            if k == 0 {
                return p[0].1;
            }
            if k == p.len() {
                return p[p.len() - 1].1;
            }
            let (a, b) = (p[k - 1], p[k]);
            a.1 + (b.1 - a.1) * (t - a.0) / (b.0 - a.0)
        }
    }
}

/// One effect of a sound as the track writes it: its kind (the tag, lower camel case) and its values by name.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Effect {
    pub kind: String,
    #[serde(default)]
    pub values: BTreeMap<String, Level>,
    /// its choice that is not a number, when it has one (an `<Eq>`'s `shape`, a `<Denoise>`'s `model`)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub choice: Option<String>,
}

/// Freeverb's comb lengths at 44.1 kHz (Jezar at Dreampoint, 2000, public domain) and how much longer the right
/// side's are: the engine's reverb runs them (engine/src/effects.rs), and how long a room rings is read from them here.
pub const REVERB_COMBS: [usize; 8] = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
pub const REVERB_SPREAD: usize = 23;

/// Seconds a sound's `effects` go on sounding once it stops: as long as its largest room (`<Reverb>`) takes to fall
/// 80 dB, after its pre-delay, or its longest echo (`<Echo>`) to fall as far; 0 with neither. A keyed value counts at
/// its largest.
pub fn ring(effects: &[Effect]) -> f64 {
    effects
        .iter()
        .map(|e| {
            let most = |name: &str, default: f64| {
                e.values.get(name).map_or(default, |l| match l {
                    Level::Still(v) => *v,
                    Level::Curve(p) => p.iter().map(|q| q.1).fold(f64::MIN, f64::max),
                })
            };
            match e.kind.as_str() {
                "reverb" => {
                    let size = most("size", 50.0) / 100.0;
                    let feedback = (0.7 + 0.28 * size.clamp(0.0, 1.0)).min(0.999);
                    let loops = (1e-4f64).ln() / feedback.ln();
                    let longest =
                        (REVERB_COMBS[REVERB_COMBS.len() - 1] + REVERB_SPREAD) as f64 / 44_100.0;
                    loops * longest + most("predelay", 10.0).max(0.0) * 1e-3
                }
                "echo" => {
                    let feedback = (most("feedback", 40.0) / 100.0).clamp(0.0, 0.95);
                    let time = most("time", 300.0).clamp(1.0, 2000.0) * 1e-3;
                    // the first repeat, then each until it is 80 dB down
                    let loops = if feedback > 0.0 {
                        (1e-4f64).ln() / feedback.ln()
                    } else {
                        0.0
                    };
                    time * (1.0 + loops)
                }
                _ => 0.0,
            }
        })
        .fold(0.0, f64::max)
}

/// One value an effect takes, as an agent or a panel reads it: its name, range, unit and default, in the fields of
/// the Web Audio Modules parameter descriptor (`id`, `label`, `type`, `minValue`, `maxValue`, `defaultValue`, `units`).
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Param {
    pub id: &'static str,
    pub label: &'static str,
    #[serde(rename = "type")]
    pub ty: &'static str,
    pub min_value: f64,
    pub max_value: f64,
    pub default_value: f64,
    pub units: &'static str,
    /// whether it may be keyframed
    pub keys: bool,
}

const fn float(
    id: &'static str,
    label: &'static str,
    min: f64,
    max: f64,
    default: f64,
    units: &'static str,
) -> Param {
    Param {
        id,
        label,
        ty: "float",
        min_value: min,
        max_value: max,
        default_value: default,
        units,
        keys: true,
    }
}

const fn held(p: Param) -> Param {
    Param { keys: false, ..p }
}

const fn int(p: Param) -> Param {
    Param { ty: "int", ..p }
}

/// An effect, as its tag names it, with the values it takes.
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Kind {
    pub tag: &'static str,
    pub label: &'static str,
    pub params: &'static [Param],
    /// the value it takes that is a name, not a number, when it has one
    #[serde(skip_serializing_if = "Option::is_none")]
    pub choice: Option<Choice>,
}

/// A value an effect takes by name (an `<Eq>`'s `shape`): one of `values`, the first when not written. Held for the
/// whole sound.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Choice {
    pub id: &'static str,
    pub label: &'static str,
    pub values: &'static [&'static str],
}

pub const KINDS: &[Kind] = &[
    Kind {
        tag: "HighPass",
        label: "High-pass filter",
        params: &[
            float("frequency", "Frequency", 20.0, 2000.0, 80.0, "Hz"),
            int(held(float("slope", "Slope", 12.0, 48.0, 12.0, "dB/oct"))),
        ],
        choice: None,
    },
    Kind {
        tag: "LowPass",
        label: "Low-pass filter",
        params: &[
            float("frequency", "Frequency", 200.0, 20000.0, 12000.0, "Hz"),
            int(held(float("slope", "Slope", 12.0, 48.0, 12.0, "dB/oct"))),
        ],
        choice: None,
    },
    Kind {
        tag: "Eq",
        label: "EQ band",
        params: &[
            float("frequency", "Frequency", 20.0, 20000.0, 1000.0, "Hz"),
            float("gain", "Gain", -24.0, 24.0, 0.0, "dB"),
            float("q", "Q", 0.1, 18.0, 0.707, ""),
        ],
        choice: Some(Choice {
            id: "shape",
            label: "Shape",
            values: &["peak", "lowShelf", "highShelf", "notch"],
        }),
    },
    Kind {
        tag: "Compressor",
        label: "Compressor",
        params: &[
            float("threshold", "Threshold", -60.0, 0.0, -18.0, "dB"),
            float("ratio", "Ratio", 1.0, 20.0, 3.0, ":1"),
            float("attack", "Attack", 0.1, 200.0, 10.0, "ms"),
            float("release", "Release", 10.0, 2000.0, 100.0, "ms"),
            float("knee", "Knee", 0.0, 24.0, 6.0, "dB"),
            float("makeup", "Makeup gain", 0.0, 24.0, 0.0, "dB"),
        ],
        choice: None,
    },
    Kind {
        tag: "Gate",
        label: "Noise gate",
        params: &[
            float("threshold", "Threshold", -80.0, 0.0, -50.0, "dB"),
            float("range", "Range", 0.0, 80.0, 40.0, "dB"),
            float("attack", "Attack", 0.1, 50.0, 1.0, "ms"),
            float("hold", "Hold", 0.0, 1000.0, 50.0, "ms"),
            float("release", "Release", 5.0, 2000.0, 150.0, "ms"),
        ],
        choice: None,
    },
    Kind {
        tag: "DeEsser",
        label: "De-esser",
        params: &[
            float("frequency", "Frequency", 2000.0, 12000.0, 6000.0, "Hz"),
            float("threshold", "Threshold", -60.0, 0.0, -30.0, "dB"),
            float("range", "Range", 0.0, 24.0, 8.0, "dB"),
        ],
        choice: None,
    },
    Kind {
        tag: "DeHum",
        label: "De-hum",
        params: &[
            held(float(
                "frequency",
                "Mains frequency",
                40.0,
                70.0,
                50.0,
                "Hz",
            )),
            int(held(float("harmonics", "Harmonics", 1.0, 8.0, 4.0, ""))),
            held(float("q", "Q", 5.0, 100.0, 30.0, "")),
        ],
        choice: None,
    },
    Kind {
        tag: "Limiter",
        label: "Limiter",
        params: &[
            held(float("ceiling", "Ceiling", -20.0, 0.0, -1.0, "dBTP")),
            held(float("release", "Release", 10.0, 1000.0, 100.0, "ms")),
        ],
        choice: None,
    },
    Kind {
        tag: "Reverb",
        label: "Reverb",
        params: &[
            float("mix", "Mix", 0.0, 100.0, 20.0, "%"),
            float("size", "Room size", 0.0, 100.0, 50.0, "%"),
            float("damping", "Damping", 0.0, 100.0, 50.0, "%"),
            float("width", "Width", 0.0, 100.0, 100.0, "%"),
            held(float("predelay", "Pre-delay", 0.0, 200.0, 10.0, "ms")),
        ],
        choice: None,
    },
    // what changes how a voice sounds (engine/src/voice.rs): a chipmunk or a giant, a robot, an echo, a telephone or
    // a megaphone with the filters
    Kind {
        tag: "PitchShift",
        label: "Pitch shift",
        params: &[
            float("semitones", "Semitones", -24.0, 24.0, 5.0, "st"),
            float("mix", "Mix", 0.0, 100.0, 100.0, "%"),
        ],
        choice: None,
    },
    Kind {
        tag: "RingModulator",
        label: "Ring modulator (robot)",
        params: &[
            float("frequency", "Frequency", 10.0, 2000.0, 50.0, "Hz"),
            float("mix", "Mix", 0.0, 100.0, 100.0, "%"),
        ],
        choice: None,
    },
    Kind {
        tag: "Echo",
        label: "Echo",
        params: &[
            held(float("time", "Time", 1.0, 2000.0, 300.0, "ms")),
            float("feedback", "Feedback", 0.0, 95.0, 40.0, "%"),
            float("mix", "Mix", 0.0, 100.0, 50.0, "%"),
        ],
        choice: None,
    },
    Kind {
        tag: "Distortion",
        label: "Distortion",
        params: &[
            float("drive", "Drive", 0.0, 40.0, 12.0, "dB"),
            float("output", "Output", -24.0, 12.0, 0.0, "dB"),
            float("mix", "Mix", 0.0, 100.0, 100.0, "%"),
        ],
        choice: None,
    },
    // worked out once for the whole file, before the sound is mixed (ops/denoise.ts): first in a sound, held
    Kind {
        tag: "Denoise",
        label: "Noise reduction",
        params: &[held(float("reduce", "Reduction", 0.0, 100.0, 100.0, "dB"))],
        choice: Some(Choice {
            id: "model",
            label: "Model",
            values: &["deepFilterNet3", "rnnoise"],
        }),
    },
];

/// The effect that is worked out off line for the whole file before anything else runs: a sound holds it first.
pub const OFFLINE: &str = "Denoise";

/// The effect a tag names, as the track writes its kind (lower camel case) or as TSX writes its tag.
pub fn kind(name: &str) -> Option<&'static Kind> {
    KINDS.iter().find(|k| k.tag == name || camel(k.tag) == name)
}

/// `HighPass` as `highPass`.
pub fn camel(tag: &str) -> String {
    let mut c = tag.chars();
    c.next().map_or_else(String::new, |f| {
        f.to_ascii_lowercase().to_string() + c.as_str()
    })
}
