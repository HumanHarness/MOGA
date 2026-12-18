//! Camera Log: the log curves cameras record in, and the colour interpretations a person gives a file that says
//! nothing about them ([`INTERPRETATIONS`]). A Log curve decodes to scene-linear light, an 18 % grey card at 0.18,
//! which the working space takes as it is (1.0 at reference white); the camera's gamut comes in through
//! [`super::Primaries`] like any other.
//!
//! Each curve follows its maker's white paper, in the form the ACES configs give it (OpenColorIO's
//! `LogCameraTransform` and builtins); `cargo test` checks every one against the `ocio` crate's processor, which ports
//! OpenColorIO, and F-Log, F-Log2 and F-Log2 C, which it lacks, against Fujifilm's published grey and code values.
//!
//! **Code values.** The makers state their curves on two scales. Sony, Panasonic, ARRI, DJI and Fujifilm give them on
//! the full 10-bit code range, `code / 1023` (S-Log3's grey at code 420, V-Log's at 433, LogC3's at 400, F-Log's at
//! 470); Canon and Apple on the video-range signal, `(code − 64) / 876`, what they call IRE (Canon Log 3's grey at
//! 34.3 %, as ACES's Canon input transforms convert it first). [`decode`] and [`encode`] take `code / 1023` for all of
//! them and convert, so a decoder that has expanded a video-range stream to `(code − 64) / 876` turns it back first.

use super::Transfer;

/// A log curve in OpenColorIO's `LogCameraTransform` form: above the break, `log = log_slope · log_base(lin_slope · x +
/// lin_offset) + log_offset`; below it a straight line through the break, of `linear_slope` or the curve's own slope
/// there.
struct LogCamera {
    base: f64,
    log_slope: f64,
    log_offset: f64,
    lin_slope: f64,
    lin_offset: f64,
    /// linear value where the line takes over
    lin_break: f64,
    linear_slope: Option<f64>,
}

impl LogCamera {
    fn log_at_break(&self) -> f64 {
        self.log_slope * (self.lin_slope * self.lin_break + self.lin_offset).log(self.base)
            + self.log_offset
    }

    fn slope(&self) -> f64 {
        self.linear_slope.unwrap_or_else(|| {
            self.log_slope * self.lin_slope
                / ((self.lin_slope * self.lin_break + self.lin_offset) * self.base.ln())
        })
    }

    fn decode(&self, y: f64) -> f64 {
        let at_break = self.log_at_break();
        if y >= at_break {
            (self.base.powf((y - self.log_offset) / self.log_slope) - self.lin_offset)
                / self.lin_slope
        } else {
            self.lin_break + (y - at_break) / self.slope()
        }
    }

    fn encode(&self, x: f64) -> f64 {
        if x >= self.lin_break {
            self.log_slope * (self.lin_slope * x + self.lin_offset).log(self.base) + self.log_offset
        } else {
            self.log_at_break() + (x - self.lin_break) * self.slope()
        }
    }
}

/// Sony S-Log3 (S-Log3 technical summary): grey at code 420, black at 95.
const S_LOG3: LogCamera = LogCamera {
    base: 10.0,
    log_slope: 261.5 / 1023.0,
    log_offset: 420.0 / 1023.0,
    lin_slope: 1.0 / 0.19,
    lin_offset: 0.01 / 0.19,
    lin_break: 0.01125,
    linear_slope: Some((171.210_294_692_9 - 95.0) / 0.01125 / 1023.0),
};

/// Panasonic V-Log (V-Log/V-Gamut reference manual): cut 0.01, b 0.00873, c 0.241514, d 0.598206.
const V_LOG: LogCamera = LogCamera {
    base: 10.0,
    log_slope: 0.241514,
    log_offset: 0.598206,
    lin_slope: 1.0,
    lin_offset: 0.00873,
    lin_break: 0.01,
    linear_slope: None,
};

/// ARRI LogC3 at EI 800, the exposure index ACES and every LogC3 ProRes default to (ALEXA Log C Curve, 2017).
const LOGC3_EI800: LogCamera = LogCamera {
    base: 10.0,
    log_slope: 0.247_189_638_3,
    log_offset: 0.385_536_998_7,
    lin_slope: 1.0 / (0.18 * 0.005 * (800.0 / 400.0) / 0.01),
    lin_offset: 0.052_272_275_0,
    lin_break: (1.0 / 9.0 - 0.052_272_275_0) / (1.0 / (0.18 * 0.005 * (800.0 / 400.0) / 0.01)),
    linear_slope: None,
};

/// ARRI LogC4 (ARRI LogC4 Logarithmic Color Space Specification, 2022).
const LOGC4: LogCamera = LogCamera {
    base: 2.0,
    log_slope: 0.064_795_419_634_129_3,
    log_offset: -0.295_908_392_682_586,
    lin_slope: 2_231.826_309_067_69,
    lin_offset: 64.0,
    lin_break: -0.018_056_996_119_911_3,
    linear_slope: None,
};

/// DJI D-Log (DJI D-Log/D-Gamut white paper; ACES's DJI CSC).
const D_LOG: LogCamera = LogCamera {
    base: 10.0,
    log_slope: 0.256_662_970_719_888,
    log_offset: 0.584_555_049_073_96,
    lin_slope: 0.9892,
    lin_offset: 0.0108,
    lin_break: 0.007_580_786_75,
    linear_slope: None,
};

/// Fujifilm's F-Log family (F-Log/F-Log2/F-Log2 C data sheets): `c · log10(a · x + b) + d` from `cut1` up, `e · x +
/// f` below, `cut2` the same break on the log side.
struct FujiLog {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
    cut1: f64,
    cut2: f64,
}

impl FujiLog {
    fn decode(&self, y: f64) -> f64 {
        if y >= self.cut2 {
            10f64.powf((y - self.d) / self.c) / self.a - self.b / self.a
        } else {
            (y - self.f) / self.e
        }
    }

    fn encode(&self, x: f64) -> f64 {
        if x >= self.cut1 {
            self.c * (self.a * x + self.b).log10() + self.d
        } else {
            self.e * x + self.f
        }
    }
}

const F_LOG: FujiLog = FujiLog {
    a: 0.555556,
    b: 0.009468,
    c: 0.344676,
    d: 0.790453,
    e: 8.735631,
    f: 0.092864,
    cut1: 0.00089,
    cut2: 0.100_537_775_223_865,
};

/// F-Log2, and F-Log2 C: the same curve, on F-Gamut and F-Gamut C.
const F_LOG2: FujiLog = FujiLog {
    a: 5.555556,
    b: 0.064829,
    c: 0.245281,
    d: 0.384316,
    e: 8.799461,
    f: 0.092864,
    cut1: 0.000889,
    cut2: 0.100_686_685_370_811,
};

/// Canon Log 2 and 3 (Canon Log Gamma Curves white paper) give reflectance where a grey card is 0.2; ACES scales them
/// by 0.9 so it lands at 0.18, as here.
const CANON_SCALE: f64 = 0.9;

/// Canon Log 2: `c · log10(a · x + 1) + d`, mirrored about 0 below `d`.
const CLOG2_A: f64 = 87.099_375;
const CLOG2_C: f64 = 0.241_360_77;
const CLOG2_D: f64 = 0.092_864_125;

fn canon_log2_decode(y: f64) -> f64 {
    let x = if y < CLOG2_D {
        -(10f64.powf((CLOG2_D - y) / CLOG2_C) - 1.0) / CLOG2_A
    } else {
        (10f64.powf((y - CLOG2_D) / CLOG2_C) - 1.0) / CLOG2_A
    };
    x * CANON_SCALE
}

fn canon_log2_encode(x: f64) -> f64 {
    let x = x / CANON_SCALE;
    if x < 0.0 {
        -CLOG2_C * (-x * CLOG2_A + 1.0).log10() + CLOG2_D
    } else {
        CLOG2_C * (x * CLOG2_A + 1.0).log10() + CLOG2_D
    }
}

/// Canon Log 3: `c · log10(a · x + 1) + d` above, `c · −log10(−a · x + 1) + d_low` below, a straight line `slope · x +
/// line` between ±0.014 (signals `low` to `high`).
const CLOG3_A: f64 = 14.983_25;
const CLOG3_C: f64 = 0.367_268_45;
const CLOG3_D: f64 = 0.122_405_37;
const CLOG3_D_LOW: f64 = 0.127_839_01;
const CLOG3_SLOPE: f64 = 1.975_479_8;
const CLOG3_LINE: f64 = 0.125_122_19;
const CLOG3_LOW: f64 = 0.097_465_473;
const CLOG3_HIGH: f64 = 0.152_778_91;

fn canon_log3_decode(y: f64) -> f64 {
    let x = if y < CLOG3_LOW {
        -(10f64.powf((CLOG3_D_LOW - y) / CLOG3_C) - 1.0) / CLOG3_A
    } else if y <= CLOG3_HIGH {
        (y - CLOG3_LINE) / CLOG3_SLOPE
    } else {
        (10f64.powf((y - CLOG3_D) / CLOG3_C) - 1.0) / CLOG3_A
    };
    x * CANON_SCALE
}

fn canon_log3_encode(x: f64) -> f64 {
    let x = x / CANON_SCALE;
    if x < -0.014 {
        -CLOG3_C * (-x * CLOG3_A + 1.0).log10() + CLOG3_D_LOW
    } else if x <= 0.014 {
        CLOG3_SLOPE * x + CLOG3_LINE
    } else {
        CLOG3_C * (x * CLOG3_A + 1.0).log10() + CLOG3_D
    }
}

/// Apple Log (Apple Log Profile White Paper, 2023), on the video-range signal.
const APPLE_R0: f64 = -0.056_410_88;
const APPLE_RT: f64 = 0.01;
const APPLE_C: f64 = 47.287_112_36;
const APPLE_BETA: f64 = 0.009_640_52;
const APPLE_GAMMA: f64 = 0.085_504_79;
const APPLE_DELTA: f64 = 0.693_369_45;

fn apple_log_decode(p: f64) -> f64 {
    let pt = APPLE_C * (APPLE_RT - APPLE_R0).powi(2);
    if p >= pt {
        2f64.powf((p - APPLE_DELTA) / APPLE_GAMMA) - APPLE_BETA
    } else if p >= 0.0 {
        (p / APPLE_C).sqrt() + APPLE_R0
    } else {
        APPLE_R0
    }
}

fn apple_log_encode(r: f64) -> f64 {
    if r >= APPLE_RT {
        APPLE_GAMMA * (r + APPLE_BETA).log2() + APPLE_DELTA
    } else if r >= APPLE_R0 {
        APPLE_C * (r - APPLE_R0).powi(2)
    } else {
        0.0
    }
}

/// `code / 1023` to the video-range signal Canon's and Apple's formulas are on, and back.
fn video_range(code: f64) -> f64 {
    (code * 1023.0 - 64.0) / 876.0
}

fn full_range(signal: f64) -> f64 {
    (signal * 876.0 + 64.0) / 1023.0
}

/// A Log signal, `code / 1023`, to scene-linear light (an 18 % grey card at 0.18). `transfer` is a Log transfer
/// ([`Transfer::is_log`]); any other is returned unchanged.
pub fn decode(code: f64, transfer: Transfer) -> f64 {
    match transfer {
        Transfer::SLog3 => S_LOG3.decode(code),
        Transfer::VLog => V_LOG.decode(code),
        Transfer::CanonLog2 => canon_log2_decode(video_range(code)),
        Transfer::CanonLog3 => canon_log3_decode(video_range(code)),
        Transfer::LogC3 => LOGC3_EI800.decode(code),
        Transfer::LogC4 => LOGC4.decode(code),
        Transfer::AppleLog => apple_log_decode(video_range(code)),
        Transfer::DLog => D_LOG.decode(code),
        Transfer::FLog => F_LOG.decode(code),
        Transfer::FLog2 => F_LOG2.decode(code),
        Transfer::Srgb | Transfer::Linear | Transfer::Pq | Transfer::Hlg => code,
    }
}

/// Scene-linear light to a Log signal, `code / 1023`: [`decode`] the other way.
pub fn encode(linear: f64, transfer: Transfer) -> f64 {
    match transfer {
        Transfer::SLog3 => S_LOG3.encode(linear),
        Transfer::VLog => V_LOG.encode(linear),
        Transfer::CanonLog2 => full_range(canon_log2_encode(linear)),
        Transfer::CanonLog3 => full_range(canon_log3_encode(linear)),
        Transfer::LogC3 => LOGC3_EI800.encode(linear),
        Transfer::LogC4 => LOGC4.encode(linear),
        Transfer::AppleLog => full_range(apple_log_encode(linear)),
        Transfer::DLog => D_LOG.encode(linear),
        Transfer::FLog => F_LOG.encode(linear),
        Transfer::FLog2 => F_LOG2.encode(linear),
        Transfer::Srgb | Transfer::Linear | Transfer::Pq | Transfer::Hlg => linear,
    }
}

/// A curve of the `LogCamera` or `FujiLog` form as the shader decodes it (colour.wgsl `log_curve`): from signal `cut`
/// up `(base^((y − d) / c) − b) / a`, under it the line `(y − f) / e`.
fn curve(base: f64, [a, b, c, d]: [f64; 4], cut: f64, e: f64, f: f64) -> String {
    format!(
        "log_curve(c, vec4<f32>({base:?}, {a:?}, {b:?}, {c:?}), vec4<f32>({d:?}, {cut:?}, {e:?}, {f:?}))"
    )
}

impl LogCamera {
    fn wgsl(&self) -> String {
        let (cut, slope) = (self.log_at_break(), self.slope());
        curve(
            self.base,
            [
                self.lin_slope,
                self.lin_offset,
                self.log_slope,
                self.log_offset,
            ],
            cut,
            slope,
            cut - slope * self.lin_break,
        )
    }
}

impl FujiLog {
    fn wgsl(&self) -> String {
        curve(
            10.0,
            [self.a, self.b, self.c, self.d],
            self.cut2,
            self.e,
            self.f,
        )
    }
}

/// The shaders' `camera_decode`, [`decode`] on the GPU, with every curve's numbers written from the ones here.
pub(crate) fn wgsl() -> String {
    let case =
        |t: Transfer, body: String| format!("    case {}u: {{ return {body}; }}\n", t.id() as u32);
    let mut s = String::from(
        "// A Log signal, code / 1023, to scene-linear light: colour/camera.rs decode, written by its wgsl\n\
         fn camera_decode(c: vec3<f32>, transfer: u32) -> vec3<f32> {\n  switch transfer {\n",
    );
    s += &case(Transfer::SLog3, S_LOG3.wgsl());
    s += &case(Transfer::VLog, V_LOG.wgsl());
    s += &case(Transfer::CanonLog2, "canon_log2(video_range(c))".into());
    s += &case(Transfer::CanonLog3, "canon_log3(video_range(c))".into());
    s += &case(Transfer::LogC3, LOGC3_EI800.wgsl());
    s += &case(Transfer::LogC4, LOGC4.wgsl());
    s += &case(Transfer::AppleLog, "apple_log(video_range(c))".into());
    s += &case(Transfer::DLog, D_LOG.wgsl());
    s += &case(Transfer::FLog, F_LOG.wgsl());
    s += &case(Transfer::FLog2, F_LOG2.wgsl());
    s += "    default: { return c; }\n  }\n}\n";
    // and back: scene-linear light to code / 1023 (encode), the same curves' numbers inverted
    s += "// Scene-linear light to a Log signal, code / 1023: colour/camera.rs encode, written by its wgsl\n\
          fn camera_encode(c: vec3<f32>, transfer: u32) -> vec3<f32> {\n  switch transfer {\n";
    let inverse = |body: String| body.replacen("log_curve(", "log_curve_encode(", 1);
    s += &case(Transfer::SLog3, inverse(S_LOG3.wgsl()));
    s += &case(Transfer::VLog, inverse(V_LOG.wgsl()));
    s += &case(
        Transfer::CanonLog2,
        "full_range(canon_log2_encode(c))".into(),
    );
    s += &case(
        Transfer::CanonLog3,
        "full_range(canon_log3_encode(c))".into(),
    );
    s += &case(Transfer::LogC3, inverse(LOGC3_EI800.wgsl()));
    s += &case(Transfer::LogC4, inverse(LOGC4.wgsl()));
    s += &case(Transfer::AppleLog, "full_range(apple_log_encode(c))".into());
    s += &case(Transfer::DLog, inverse(D_LOG.wgsl()));
    s += &case(Transfer::FLog, inverse(F_LOG.wgsl()));
    s += &case(Transfer::FLog2, inverse(F_LOG2.wgsl()));
    s += "    default: { return c; }\n  }\n}\n";
    s += &format!(
        "const CANON_SCALE: f32 = {CANON_SCALE:?};\n\
         const CLOG2: vec3<f32> = vec3<f32>({CLOG2_A:?}, {CLOG2_C:?}, {CLOG2_D:?});\n\
         const CLOG3: vec4<f32> = vec4<f32>({CLOG3_A:?}, {CLOG3_C:?}, {CLOG3_D:?}, {CLOG3_D_LOW:?});\n\
         const CLOG3_LINE: vec4<f32> = vec4<f32>({CLOG3_SLOPE:?}, {CLOG3_LINE:?}, {CLOG3_LOW:?}, {CLOG3_HIGH:?});\n\
         const APPLE: vec3<f32> = vec3<f32>({APPLE_R0:?}, {APPLE_RT:?}, {APPLE_C:?});\n\
         const APPLE_LOG: vec3<f32> = vec3<f32>({APPLE_BETA:?}, {APPLE_GAMMA:?}, {APPLE_DELTA:?});\n"
    );
    s
}

/// A colour interpretation: what a person (or MOGA, from a file's metadata) says a file was recorded in when its own
/// tags do not say. Saved by its `id` with the file's media record.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Interpretation {
    /// What it is saved as: stable, never renamed
    pub id: &'static str,
    /// The camera maker, as a picker groups them
    pub maker: &'static str,
    /// Its name as the maker writes it
    pub name: &'static str,
    pub transfer: Transfer,
    pub primaries: super::Primaries,
}

/// Every camera Log interpretation MOGA reads.
pub const INTERPRETATIONS: &[Interpretation] = {
    use super::Primaries as P;
    use Transfer as T;
    const fn i(
        id: &'static str,
        maker: &'static str,
        name: &'static str,
        transfer: Transfer,
        primaries: P,
    ) -> Interpretation {
        Interpretation {
            id,
            maker,
            name,
            transfer,
            primaries,
        }
    }
    &[
        i(
            "slog3-sgamut3",
            "Sony",
            "S-Log3 / S-Gamut3",
            T::SLog3,
            P::SGamut3,
        ),
        i(
            "slog3-sgamut3cine",
            "Sony",
            "S-Log3 / S-Gamut3.Cine",
            T::SLog3,
            P::SGamut3Cine,
        ),
        i(
            "vlog-vgamut",
            "Panasonic",
            "V-Log / V-Gamut",
            T::VLog,
            P::VGamut,
        ),
        i(
            "clog2-cgamut",
            "Canon",
            "Canon Log 2 / Cinema Gamut",
            T::CanonLog2,
            P::CinemaGamut,
        ),
        i(
            "clog3-cgamut",
            "Canon",
            "Canon Log 3 / Cinema Gamut",
            T::CanonLog3,
            P::CinemaGamut,
        ),
        i(
            "logc3-awg3",
            "ARRI",
            "LogC3 (EI 800) / ARRI Wide Gamut 3",
            T::LogC3,
            P::ArriWideGamut3,
        ),
        i(
            "logc4-awg4",
            "ARRI",
            "LogC4 / ARRI Wide Gamut 4",
            T::LogC4,
            P::ArriWideGamut4,
        ),
        i(
            "applelog",
            "Apple",
            "Apple Log / Rec.2020",
            T::AppleLog,
            P::Bt2020,
        ),
        i(
            "applelog2-awg",
            "Apple",
            "Apple Log 2 / Apple Wide Gamut",
            T::AppleLog,
            P::AppleWideGamut,
        ),
        i("dlog-dgamut", "DJI", "D-Log / D-Gamut", T::DLog, P::DGamut),
        i(
            "flog-fgamut",
            "Fujifilm",
            "F-Log / F-Gamut",
            T::FLog,
            P::Bt2020,
        ),
        i(
            "flog2-fgamut",
            "Fujifilm",
            "F-Log2 / F-Gamut",
            T::FLog2,
            P::Bt2020,
        ),
        i(
            "flog2c-fgamutc",
            "Fujifilm",
            "F-Log2 C / F-Gamut C",
            T::FLog2,
            P::FGamutC,
        ),
    ]
};

/// The interpretation saved as `id`.
pub fn interpretation(id: &str) -> Option<&'static Interpretation> {
    INTERPRETATIONS.iter().find(|i| i.id == id)
}

/// Points along each side of a baked look ([`cube`]): enough for a thumbnail or a cover, whose pixels are 8 bits and
/// whose input is a Log curve, so the points sit evenly in the footage's own steps.
pub const CUBE_SIZE: usize = 37;

/// An interpretation's footage as the engine draws it in an sRGB frame ([`super::to_working_in`],
/// [`super::from_working`]), as a `.cube` 3D LUT for what draws a file without the engine: ffmpeg's `lut3d` makes the
/// project's thumbnails, placeholders and package covers (`ops/media-read.ts`). Its input is R′G′B′ as the code value
/// over 1023 (what `Planes::codes` reads), red changing fastest; its output is unclipped linear sRGB.
pub fn cube(it: &Interpretation, size: usize) -> String {
    use super::{Output, Source, to_working_in};
    let source = Source::interpret(it.id).expect("an interpretation of the table");
    let mut s = format!(
        "TITLE \"{} {} in linear sRGB\"\n# Written by MOGA's engine (colour::camera::cube); its input is R'G'B' as code / 1023\nLUT_3D_SIZE {size}\n",
        it.maker, it.name
    );
    let at = |i: usize| i as f64 / (size - 1) as f64;
    for b in 0..size {
        for g in 0..size {
            for r in 0..size {
                let [r, g, b] = to_working_in([at(r), at(g), at(b)], source, Output::Srgb);
                s.push_str(&format!("{r:.6} {g:.6} {b:.6}\n"));
            }
        }
    }
    s
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::super::{Primaries, Source, mul_vec, to_working};
    use super::*;

    /// The ACES studio config OpenColorIO ships (ACES 2.0), as the `ocio` crate builds it in.
    fn config() -> ocio::Config {
        ocio::Config::create_from_builtin_config("studio-config-v4.0.0_aces-v2.0_ocio-v2.5")
            .unwrap()
    }

    fn apply(p: &ocio::Processor, rgb: [f64; 3]) -> [f64; 3] {
        let mut v = rgb.map(|c| c as f32);
        p.default_cpu_processor().apply_rgb(&mut v);
        v.map(f64::from)
    }

    /// Every code from black's to past white's, 0 to 1 in 1/1023 steps, the way a 10-bit file holds them.
    fn codes() -> impl Iterator<Item = f64> {
        (0..=1023).map(|c| c as f64 / 1023.0)
    }

    /// Agreement to 0.1 % of the value or 1e-5 absolute: the `ocio` crate's CPU processor runs in f32 and computes
    /// some curves through half-float lookup tables (Apple Log) or 4096-entry ones (Canon Log).
    fn agrees(ours: f64, theirs: f64, rel: f64) -> bool {
        (ours - theirs).abs() <= 1e-5 + rel * theirs.abs()
    }

    /// For each interpretation in the ACES config, its colour space there and its linear twin (the same gamut).
    const IN_CONFIG: &[(&str, &str, &str)] = &[
        ("slog3-sgamut3", "S-Log3 S-Gamut3", "Linear S-Gamut3"),
        (
            "slog3-sgamut3cine",
            "S-Log3 S-Gamut3.Cine",
            "Linear S-Gamut3.Cine",
        ),
        ("vlog-vgamut", "V-Log V-Gamut", "Linear V-Gamut"),
        (
            "clog2-cgamut",
            "CanonLog2 CinemaGamut D55",
            "Linear CinemaGamut D55",
        ),
        (
            "clog3-cgamut",
            "CanonLog3 CinemaGamut D55",
            "Linear CinemaGamut D55",
        ),
        (
            "logc3-awg3",
            "ARRI LogC3 (EI800)",
            "Linear ARRI Wide Gamut 3",
        ),
        ("logc4-awg4", "ARRI LogC4", "Linear ARRI Wide Gamut 4"),
        ("applelog", "Apple Log", "Linear Rec.2020"),
        ("dlog-dgamut", "D-Log D-Gamut", "Linear D-Gamut"),
    ];

    /// The signal the ACES config's colour space takes for `code / 1023`: Canon's and Apple's are video range.
    fn their_signal(transfer: Transfer, code: f64) -> f64 {
        if matches!(
            transfer,
            Transfer::AppleLog | Transfer::CanonLog2 | Transfer::CanonLog3
        ) {
            video_range(code)
        } else {
            code
        }
    }

    #[test]
    fn log_curves_decode_as_opencolorio_does() {
        let config = config();
        for (id, log, linear) in IN_CONFIG {
            let t = interpretation(id).unwrap().transfer;
            let p = config.get_processor(log, linear).unwrap();
            // the lookup tables some curves run through are coarser near black
            let rel = if t == Transfer::AppleLog { 2e-3 } else { 1e-3 };
            // Canon's curves run through a lookup table on 0 to 1, which clamps what is under video black
            for code in codes().filter(|c| (0.0..=1.0).contains(&their_signal(t, *c))) {
                let theirs = apply(&p, [their_signal(t, code); 3])[0];
                let ours = decode(code, t);
                assert!(
                    agrees(ours, theirs, rel),
                    "{id} at code {:.0}: {ours} vs {theirs}",
                    code * 1023.0
                );
            }
        }
    }

    #[test]
    fn log_curves_round_trip() {
        let transfers = INTERPRETATIONS.iter().map(|i| i.transfer);
        for t in transfers {
            for code in codes() {
                let back = encode(decode(code, t), t);
                // Apple Log is flat below its own black (R0): every code under it decodes to R0
                if t == Transfer::AppleLog && video_range(code) < 0.0 {
                    continue;
                }
                assert!((back - code).abs() < 1e-9, "{t:?} at {code}: {back}");
            }
        }
    }

    #[test]
    fn grey_lands_at_018() {
        // each maker's own 18 % grey: S-Log3 code 420, V-Log 433, LogC3 (EI 800) 400, F-Log 470 and F-Log2 400
        // (Fujifilm's data sheet); Canon Log 2 39.8 % and Canon Log 3 34.3 % IRE, Apple Log 48.8 % IRE
        for (t, code) in [
            (Transfer::SLog3, 420.0 / 1023.0),
            (Transfer::VLog, 433.0 / 1023.0),
            (Transfer::CanonLog2, full_range(0.398)),
            (Transfer::CanonLog3, full_range(0.343)),
            (Transfer::AppleLog, full_range(0.488)),
            (Transfer::LogC3, 400.0 / 1023.0),
            (Transfer::FLog, 470.0 / 1023.0),
            (Transfer::FLog2, 400.0 / 1023.0),
        ] {
            let l = decode(code, t);
            assert!((l - 0.18).abs() < 0.006, "{t:?}: {l}");
        }
    }

    #[test]
    fn fujifilm_log_codes_are_the_data_sheets() {
        // GFX ETERNA white paper (2026), "Code Value": input reflection 0, 18 % and 90 % to 10-bit codes
        for (t, want) in [
            (Transfer::FLog, [95.0, 470.0, 705.0]),
            (Transfer::FLog2, [95.0, 400.0, 570.0]),
        ] {
            for (x, want) in [0.0, 0.18, 0.90].into_iter().zip(want) {
                let code = encode(x, t) * 1023.0;
                assert!(
                    (code - want).abs() < 0.6,
                    "{t:?} at {x}: {code}, not {want}"
                );
            }
        }
    }

    #[test]
    fn camera_gamuts_are_the_ones_opencolorio_has() {
        // The ACES config converts each linear camera gamut to ACES2065-1 (AP0, D60 white) with a matrix made from the
        // maker's primaries and a chromatic adaptation (CAT02 for most, Bradford for some). The same matrix built from
        // the primaries here, with OpenColorIO's own code, must be that one: it checks the primaries, digit for digit.
        use ocio::builtins::color_matrix_helpers::{
            ACES_AP0, AdaptationMethod, Primaries as Prims, build_conversion_matrix,
        };
        let config = config();
        let mut gamuts: Vec<(Primaries, &str)> = IN_CONFIG
            .iter()
            .map(|(id, _, linear)| (interpretation(id).unwrap().primaries, *linear))
            .collect();
        gamuts.retain(|(p, _)| *p != Primaries::Bt2020);
        for (p, linear) in gamuts {
            let [r, g, b] = p.xy();
            let ours = Prims::new((r[0], r[1]), (g[0], g[1]), (b[0], b[1]), (0.3127, 0.3290));
            let theirs = config.get_processor(linear, "ACES2065-1").unwrap();
            let fits = [AdaptationMethod::Cat02, AdaptationMethod::Bradford]
                .into_iter()
                .any(|method| {
                    let m = build_conversion_matrix(&ours, &ACES_AP0, method).unwrap();
                    [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]]
                        .into_iter()
                        .all(|rgb| {
                            let t = apply(&theirs, rgb);
                            (0..3).all(|row| {
                                (m[row * 4] * rgb[0]
                                    + m[row * 4 + 1] * rgb[1]
                                    + m[row * 4 + 2] * rgb[2]
                                    - t[row])
                                    .abs()
                                    < 2e-6
                            })
                        })
                });
            assert!(fits, "{p:?}: not the primaries of {linear}");
        }
    }

    #[test]
    fn camera_gamuts_reach_the_working_space() {
        // through ACES as the config goes (adapting to D60 with CAT02 and back with Bradford), within what that round
        // trip of adaptations costs (up to 0.7 % of a primary of Cinema Gamut, the widest); this module stays in D65
        // throughout, and its primaries are exactly OpenColorIO's (above)
        let config = config();
        for (id, _, linear) in IN_CONFIG {
            let p = interpretation(id).unwrap().primaries;
            let theirs = config
                .get_processor(linear, "Linear Rec.709 (sRGB)")
                .unwrap();
            for rgb in [
                [1.0, 0.0, 0.0],
                [0.0, 1.0, 0.0],
                [0.0, 0.0, 1.0],
                [0.18, 0.18, 0.18],
                [0.9, 0.4, 0.1],
            ] {
                let t = apply(&theirs, rgb);
                let ours = mul_vec(p.to_working(), rgb);
                assert!(
                    (0..3).all(|c| (ours[c] - t[c]).abs() < 1e-2),
                    "{id} {rgb:?}: {ours:?} vs {t:?}"
                );
            }
        }
    }

    #[test]
    fn apple_wide_gamut_is_apples() {
        // Apple Log 2: the builtin takes the Log signal to ACES2065-1; ACES2065-1 to the working space as the config
        // does. Compared at code values, through our whole decode.
        let config = config();
        let awg = ocio::Transform::Builtin(ocio::BuiltinTransform::new(
            "APPLE_LOG-APPLEWG_to_ACES2065-1",
        ));
        let to_aces = config
            .get_processor_for_transform(&awg, ocio::TransformDirection::Forward)
            .unwrap();
        let to_working_space = config
            .get_processor("ACES2065-1", "Linear Rec.709 (sRGB)")
            .unwrap();
        let s = Source::interpret("applelog2-awg").unwrap();
        for rgb in [[0.6, 0.3, 0.2], [0.45, 0.45, 0.45], [0.3, 0.55, 0.7]] {
            let theirs = apply(&to_working_space, apply(&to_aces, rgb.map(video_range)));
            let ours = to_working(rgb, s);
            for c in 0..3 {
                assert!(
                    (ours[c] - theirs[c]).abs() < 4e-3 * theirs[c].abs().max(0.1),
                    "{rgb:?}: {ours:?} vs {theirs:?}"
                );
            }
        }
    }

    #[test]
    fn every_interpretation_is_a_distinct_saved_id() {
        for (k, i) in INTERPRETATIONS.iter().enumerate() {
            assert!(
                i.id.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'),
                "{}",
                i.id
            );
            assert!(i.transfer.is_log(), "{}", i.id);
            assert!(
                INTERPRETATIONS[k + 1..].iter().all(|j| j.id != i.id),
                "{}",
                i.id
            );
            assert_eq!(
                Source::interpret(i.id).map(|s| (s.transfer, s.primaries)),
                Some((i.transfer, i.primaries))
            );
        }
        assert_eq!(Source::interpret("srgb"), None);
    }

    /// The project, its operations and the Studio read the interpretations from `core/colour-interpretations.json`
    /// (TypeScript cannot read this table): it lists every one here, in order, by its id, maker and name.
    #[test]
    fn the_projects_list_of_interpretations_is_this_one() {
        #[derive(serde::Deserialize, Debug, PartialEq)]
        struct Listed {
            id: String,
            maker: String,
            name: String,
        }
        let listed: Vec<Listed> =
            serde_json::from_str(include_str!("../../../core/colour-interpretations.json"))
                .unwrap();
        assert_eq!(
            crate::format::LOG_PRESETS[1..],
            crate::format::CST_SPACES[1..]
        );
        assert_eq!(crate::format::CST_SPACES[0], "working");
        assert_eq!(crate::format::LOG_PRESETS[0], "inherit");
        assert_eq!(
            &crate::format::LOG_PRESETS[1..],
            listed.iter().map(|p| p.id.as_str()).collect::<Vec<_>>()
        );
        let here: Vec<Listed> = INTERPRETATIONS
            .iter()
            .map(|i| Listed {
                id: i.id.into(),
                maker: i.maker.into(),
                name: i.name.into(),
            })
            .collect();
        assert_eq!(
            listed, here,
            "core/colour-interpretations.json lists another set"
        );
    }

    /// The looks ffmpeg draws thumbnails and covers with (`core/colour-luts/<id>.cube`) are this table's: one for every
    /// interpretation, each what [`cube`] bakes now. `MOGA_WRITE_CUBES=1 cargo test` writes them again.
    #[test]
    fn the_baked_looks_are_these() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/colour-luts");
        let write = std::env::var_os("MOGA_WRITE_CUBES").is_some();
        if write {
            std::fs::create_dir_all(&dir).unwrap();
        }
        let mut files: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        files.sort();
        for it in INTERPRETATIONS {
            let made = cube(it, CUBE_SIZE);
            let file = dir.join(format!("{}.cube", it.id));
            if write {
                std::fs::write(&file, &made).unwrap();
                continue;
            }
            let kept = std::fs::read_to_string(&file)
                .unwrap_or_else(|e| panic!("{}: {e}", file.display()));
            let (kept, made): (Vec<&str>, Vec<&str>) =
                (kept.lines().collect(), made.lines().collect());
            assert_eq!(kept.len(), made.len(), "{}", it.id);
            for (k, m) in kept.iter().zip(&made) {
                let nums = |l: &str| {
                    l.split(' ')
                        .map(|v| v.parse::<f64>())
                        .collect::<Result<Vec<_>, _>>()
                };
                match (nums(k), nums(m)) {
                    // a last digit can round the other way on another machine's maths library
                    (Ok(k), Ok(m)) => assert!(
                        k.len() == m.len() && k.iter().zip(&m).all(|(k, m)| (k - m).abs() <= 2e-4),
                        "{}: {k:?} is now {m:?}",
                        it.id
                    ),
                    _ => assert_eq!(k, m, "{}", it.id),
                }
            }
        }
        let wanted: Vec<String> = INTERPRETATIONS
            .iter()
            .map(|i| format!("{}.cube", i.id))
            .collect();
        assert!(
            write || files.iter().all(|f| wanted.contains(f)),
            "a look for no interpretation: {files:?}"
        );
    }

    /// Compare the serialized look, interpolated tetrahedrally like ffmpeg, with the engine on
    /// off-grid codes spanning the tonal range, with chroma at 30% of the RGB grid's spread.
    #[test]
    fn a_baked_look_draws_what_the_engine_draws() {
        use super::super::{Output, from_working, to_working_in};
        let n = CUBE_SIZE;
        for it in INTERPRETATIONS {
            let source = Source::interpret(it.id).unwrap();
            let exact =
                |c: [f64; 3]| from_working(to_working_in(c, source, Output::Srgb), Output::Srgb);
            let table: Vec<[f64; 3]> = cube(it, n)
                .lines()
                .skip(3)
                .map(|line| {
                    let mut values = line.split_whitespace();
                    std::array::from_fn(|_| values.next().unwrap().parse().unwrap())
                })
                .collect();
            let lut = |c: [f64; 3]| {
                let p = c.map(|v| v.clamp(0.0, 1.0) * (n - 1) as f64);
                let i = p.map(|v| (v.floor() as usize).min(n - 2));
                let f = [p[0] - i[0] as f64, p[1] - i[1] as f64, p[2] - i[2] as f64];
                let at = |d: [usize; 3]| table[i[0] + d[0] + n * (i[1] + d[1] + n * (i[2] + d[2]))];
                // the tetrahedron the point is in: walk from the low corner to the high one along the largest
                // fraction first
                let mut order = [0usize, 1, 2];
                order.sort_by(|a, b| f[*b].total_cmp(&f[*a]));
                let mut corner = [0usize; 3];
                let mut out = at(corner).map(|v| v * (1.0 - f[order[0]]));
                for (k, &axis) in order.iter().enumerate() {
                    corner[axis] = 1;
                    let w = f[axis] - if k < 2 { f[order[k + 1]] } else { 0.0 };
                    let v = at(corner);
                    for ch in 0..3 {
                        out[ch] += w * v[ch];
                    }
                }
                out
            };
            let mut all = vec![];
            let steps = 23;
            for r in 0..steps {
                for g in 0..steps {
                    for b in 0..steps {
                        let c = [r, g, b].map(|k| (k as f64 + 0.37) / steps as f64);
                        let m = (c[0] + c[1] + c[2]) / 3.0;
                        let c = c.map(|v| m + (v - m) * 0.3);
                        let (e, l) = (
                            exact(c),
                            lut(c).map(|v| super::super::srgb_encode(v.clamp(0.0, 1.0))),
                        );
                        let d = (0..3).map(|ch| (e[ch] - l[ch]).abs()).fold(0.0, f64::max) * 255.0;
                        all.push(d);
                    }
                }
            }
            all.sort_by(f64::total_cmp);
            let p95 = all[all.len() * 95 / 100];
            assert!(p95 <= 2.5, "{}: p95 {p95:.4}/255", it.id);
        }
    }
}
