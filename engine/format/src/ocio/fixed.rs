//! The curves and fixed functions OpenColorIO's built-in transforms are made of (`BuiltinTransform`, built in
//! [`super::builtin`]), evaluated on the CPU in single precision with the same constants the GPU program carries
//! (`engine/src/ocio.wgsl`, kinds 10 to 12), so the two keep one source.
//!
//! OpenColorIO builds its built-in curves (PQ, HLG, Canon Log, Apple Log, ACEScc, ADX) as 1D tables sampled from
//! the formula, 4096 entries or one per half float. MOGA evaluates the formula itself: a few lines of WGSL instead of
//! a 65 536-texel table in every program, and the same figures within the tables' interpolation (tests.rs holds both
//! to OpenColorIO 2.6.0). A table clamps what it reads to its domain, so the curves OpenColorIO samples on 0 to 1 clamp
//! their input there, as the table would, and their inverses clamp the code they give back.
//!
//! The formulas, constants and fixed functions follow OpenColorIO's (`ACES.cpp`, `Displays.cpp`, `CanonCameras.cpp`,
//! `AppleCameras.cpp`, `FixedFunctionOpCPU.cpp`) and the `ocio` crate's port of them: Copyright Contributors to the
//! OpenColorIO Project, and Copyright (c) 2026 Philippe Llerena, under the BSD-3-Clause licence
//! (<https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/LICENSE>), credited in the Studio's licences
//! (scripts/studio-licenses.ts).

// The constants are OpenColorIO's, digit for digit.
#![allow(clippy::excessive_precision)]

/// A built-in curve, forward in the direction OpenColorIO's built-in transform names it. Its number is the GPU's
/// (`ocio.wgsl` `ocio_curve`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Curve {
    /// Linear light in nits / 100 to SMPTE ST 2084 (PQ), mirrored below 0 (`CURVE - LINEAR_to_ST-2084`).
    Pq = 0,
    /// SMPTE ST 2084 (PQ) to linear light in nits / 100 (`CURVE - ST-2084_to_LINEAR`), a table of its own in
    /// OpenColorIO: a code past what PQ can decode gives 0.
    PqDecode = 1,
    /// Linear light to ITU-R BT.2100 HLG with its signal at 3 for 1 (`CURVE - HLG-OETF`), mirrored below 0.
    Hlg = 2,
    /// HLG to linear light (`CURVE - HLG-OETF-INVERSE`), a table of its own in OpenColorIO.
    HlgDecode = 3,
    /// Canon Log 2 to linear light, 0.9 at Canon's white (`CURVE - CANON_CLOG2_to_LINEAR`).
    CanonLog2 = 4,
    /// Canon Log 3 to linear light (`CURVE - CANON_CLOG3_to_LINEAR`).
    CanonLog3 = 5,
    /// Apple Log to linear light (`CURVE - APPLE_LOG_to_LINEAR`).
    AppleLog = 6,
    /// ACEScc on 0 to 1 (ACEScc's -0.36 to 1.5, as `ACEScc_to_ACES2065-1`'s range leaves it) to linear light.
    AcesCc = 7,
    /// ADX's channel-independent density to relative log exposure (`ADX10_to_ACES2065-1`'s table).
    AdxDensity = 8,
}

/// PQ (SMPTE ST 2084): m1, m2, c1, c2, c3.
const PQ: [f32; 5] = {
    let m1 = 0.25 * 2610.0 / 4096.0;
    let m2 = 128.0 * 2523.0 / 4096.0;
    let c2 = 32.0 * 2413.0 / 4096.0;
    let c3 = 32.0 * 2392.0 / 4096.0;
    [
        m1 as f32,
        m2 as f32,
        (c3 - c2 + 1.0) as f32,
        c2 as f32,
        c3 as f32,
    ]
};

/// HLG with E_MAX 3 (OpenColorIO's scale): a, b, c, the break on the linear side (E_MAX / 12). c is
/// `a · ln(12 / E_MAX) + 0.5 − a · ln(4a)`, written out because `ln` is not const (a test works it out again).
const HLG: [f32; 4] = {
    const A: f64 = 0.17883277;
    const E_MAX: f64 = 3.0;
    [
        A as f32,
        ((1.0 - 4.0 * A) * E_MAX / 12.0) as f32,
        0.8078255901640123,
        (E_MAX / 12.0) as f32,
    ]
};

/// Canon Log 2: the break, its scale (log10 units), the linear scale.
const CLOG2: [f32; 3] = [0.092864125, 0.24136077, 87.099375];

/// Canon Log 3: the low break, the high break, the toe's origin, the log scale, the linear scale, the linear
/// segment's offset and slope, the shoulder's origin.
const CLOG3: [f32; 8] = [
    0.097465473,
    0.15277891,
    0.12783901,
    0.36726845,
    14.98325,
    0.12512219,
    1.9754798,
    0.12240537,
];

/// Apple Log: R0, Rt, c, beta, gamma, delta.
const APPLE_LOG: [f32; 6] = [
    -0.05641088,
    0.01,
    47.28711236,
    0.00964052,
    0.08550479,
    0.69336945,
];

/// ACEScc's range, as the built-in's RangeTransform maps it onto 0 to 1.
const ACESCC_MIN: f32 = -0.36;
const ACESCC_MAX: f32 = 1.5;

/// ADX: OpenColorIO's non-uniform table from channel-independent density to relative log exposure, (in, out) pairs.
const ADX: [[f32; 2]; 11] = [
    [-0.19, -6.0],
    [0.01, -2.721718645],
    [0.028, -2.521718645],
    [0.054, -2.321718645],
    [0.095, -2.121718645],
    [0.145, -1.921718645],
    [0.22, -1.721718645],
    [0.3, -1.521718645],
    [0.4, -1.321718645],
    [0.5, -1.121718645],
    [0.6, -0.926545676714876],
];
/// Above the table, relative log exposure rises at 100 / 55 a density unit from this reference
/// (`(7120 − 1520) / 8000 · (100 / 55) − log10(0.18)`), and stops at log10(HALF_MAX).
const ADX_REF: f32 = ((7120.0 - 1520.0) / 8000.0 * (100.0 / 55.0) + 0.744727494896694) as f32;
const ADX_TOP: f32 = 4.8162678;
const ADX_BOTTOM: f32 = -10.0;

/// The largest finite half float.
const HALF_MAX: f32 = 65504.0;

/// `std::max(a, b)`: `a` when `b` is NaN.
#[inline]
fn cmax(a: f32, b: f32) -> f32 {
    if a < b { b } else { a }
}

/// `std::min(a, b)`: `a` when `b` is NaN.
#[inline]
fn cmin(a: f32, b: f32) -> f32 {
    if b < a { b } else { a }
}

/// OpenColorIO's `Clamp`: NaN becomes the lower bound.
#[inline]
fn clamp01(v: f32) -> f32 {
    cmin(cmax(0.0, v), 1.0)
}

impl Curve {
    /// Its number in a GPU program (`ocio.wgsl` kind 10's flags, halved).
    pub(crate) fn id(self) -> u32 {
        self as u32
    }

    /// Its constants as a GPU program carries them, four to a texel.
    pub(crate) fn constants(self) -> Vec<f32> {
        match self {
            Curve::Pq | Curve::PqDecode => PQ.to_vec(),
            Curve::Hlg | Curve::HlgDecode => HLG.to_vec(),
            Curve::CanonLog2 => CLOG2.to_vec(),
            Curve::CanonLog3 => CLOG3.to_vec(),
            Curve::AppleLog => APPLE_LOG.to_vec(),
            Curve::AcesCc => vec![ACESCC_MIN, ACESCC_MAX],
            Curve::AdxDensity => {
                let mut v: Vec<f32> = ADX.iter().flatten().copied().collect();
                v.extend([ADX_REF, ADX_TOP, ADX_BOTTOM]);
                v
            }
        }
    }

    /// Whether OpenColorIO's table is one entry a half float (PQ, HLG, Apple Log, ADX): its forward input, and so
    /// its inverse's output, stays within the largest half float, a NaN read as 0.
    fn half_domain(self) -> bool {
        matches!(
            self,
            Curve::Pq
                | Curve::PqDecode
                | Curve::Hlg
                | Curve::HlgDecode
                | Curve::AppleLog
                | Curve::AdxDensity
        )
    }

    /// One channel through the curve, or through its inverse. A table's inverse reads only what the table holds,
    /// so an inverse clamps its input to the curve's values at the ends of its domain, `ends`
    /// ([`Curve::ends`]).
    #[inline]
    pub(crate) fn apply(self, v: f32, inverse: bool, ends: [f32; 2]) -> f32 {
        if !self.half_domain() {
            return self.formula(v, inverse);
        }
        if inverse {
            let out = self.formula(cmin(cmax(ends[0], v), ends[1]), true);
            cmin(cmax(-HALF_MAX, out), HALF_MAX)
        } else {
            let v = if v.is_nan() { 0.0 } else { v };
            // what the table holds: a NaN as 0, an infinity as the largest float
            let out = self.formula(cmin(cmax(-HALF_MAX, v), HALF_MAX), false);
            if out.is_nan() {
                0.0
            } else {
                cmin(cmax(-f32::MAX, out), f32::MAX)
            }
        }
    }

    /// The lowest and highest values a half-float table holds, which its inverse clamps to. PQ's decoding table
    /// is not monotonic (a code past what PQ decodes holds 0), and its inverse encodes any light: no clamp.
    pub(crate) fn ends(self) -> [f32; 2] {
        if !self.half_domain() || self == Curve::PqDecode {
            return [-f32::MAX, f32::MAX];
        }
        let none = [-f32::MAX, f32::MAX];
        [
            self.apply(-HALF_MAX, false, none),
            self.apply(HALF_MAX, false, none),
        ]
    }

    #[inline]
    fn formula(self, v: f32, inverse: bool) -> f32 {
        match (self, inverse) {
            (Curve::PqDecode, inverse) => Curve::Pq.formula(v, !inverse),
            (Curve::HlgDecode, inverse) => Curve::Hlg.formula(v, !inverse),
            (Curve::Pq, false) => {
                let [m1, m2, c1, c2, c3] = PQ;
                let y = (v.abs() * 0.01).powf(m1);
                let n = cmax(0.0, (c1 + c2 * y) / (1.0 + c3 * y)).powf(m2);
                n.copysign(v)
            }
            (Curve::Pq, true) => {
                let [m1, m2, c1, c2, c3] = PQ;
                let x = v.abs().powf(1.0 / m2);
                let l = (cmax(0.0, x - c1) / (c2 - c3 * x)).powf(1.0 / m1) * 100.0;
                l.copysign(v)
            }
            (Curve::Hlg, false) => {
                let [a, b, c, brk] = HLG;
                let e = v.abs();
                let out = if e < brk {
                    e.sqrt()
                } else {
                    a * (e - b).ln() + c
                };
                out.copysign(v)
            }
            (Curve::Hlg, true) => {
                let [a, b, c, _] = HLG;
                let e = v.abs();
                let out = if e < 0.5 {
                    e * e
                } else {
                    b + ((e - c) / a).exp()
                };
                out.copysign(v)
            }
            (Curve::CanonLog2, false) => {
                let [brk, k, lin] = CLOG2;
                let x = clamp01(v);
                let out = if x < brk {
                    -(10f32.powf((brk - x) / k) - 1.0) / lin
                } else {
                    (10f32.powf((x - brk) / k) - 1.0) / lin
                };
                out * 0.9
            }
            (Curve::CanonLog2, true) => {
                let [brk, k, lin] = CLOG2;
                let y = v / 0.9;
                clamp01(if y < 0.0 {
                    brk - k * (1.0 - lin * y).log10()
                } else {
                    brk + k * (lin * y + 1.0).log10()
                })
            }
            (Curve::CanonLog3, false) => {
                let [lo, hi, toe, k, lin, off, slope, shoulder] = CLOG3;
                let x = clamp01(v);
                let out = if x < lo {
                    -(10f32.powf((toe - x) / k) - 1.0) / lin
                } else if x <= hi {
                    (x - off) / slope
                } else {
                    (10f32.powf((x - shoulder) / k) - 1.0) / lin
                };
                out * 0.9
            }
            (Curve::CanonLog3, true) => {
                let [lo, hi, toe, k, lin, off, slope, shoulder] = CLOG3;
                let y = v / 0.9;
                clamp01(if y < (lo - off) / slope {
                    toe - k * (1.0 - lin * y).log10()
                } else if y <= (hi - off) / slope {
                    y * slope + off
                } else {
                    shoulder + k * (lin * y + 1.0).log10()
                })
            }
            (Curve::AppleLog, false) => {
                let [r0, rt, c, beta, gamma, delta] = APPLE_LOG;
                let pt = c * (rt - r0) * (rt - r0);
                if v >= pt {
                    ((v - delta) / gamma).exp2() - beta
                } else if v >= 0.0 {
                    (v / c).sqrt() + r0
                } else {
                    r0
                }
            }
            (Curve::AppleLog, true) => {
                let [r0, rt, c, beta, gamma, delta] = APPLE_LOG;
                if v >= rt {
                    gamma * (v + beta).log2() + delta
                } else if v >= r0 {
                    c * (v - r0) * (v - r0)
                } else {
                    0.0
                }
            }
            (Curve::AcesCc, false) => {
                let x = clamp01(v) * (ACESCC_MAX - ACESCC_MIN) + ACESCC_MIN;
                if x < (9.72 - 15.0) / 17.52 {
                    ((x * 17.52 - 9.72).exp2() - (-16f32).exp2()) * 2.0
                } else {
                    (x * 17.52 - 9.72).exp2()
                }
            }
            (Curve::AcesCc, true) => {
                let x = if v < (-15f32).exp2() {
                    ((v * 0.5 + (-16f32).exp2()).log2() + 9.72) / 17.52
                } else {
                    (v.log2() + 9.72) / 17.52
                };
                clamp01((x - ACESCC_MIN) / (ACESCC_MAX - ACESCC_MIN))
            }
            (Curve::AdxDensity, false) => {
                let last = ADX.len() - 1;
                if v < ADX[0][0] {
                    let slope = (ADX[1][1] - ADX[0][1]) / (ADX[1][0] - ADX[0][0]);
                    cmax(ADX_BOTTOM, ADX[0][1] - slope * (ADX[0][0] - v))
                } else if v <= ADX[last][0] {
                    let i = ADX[1..].partition_point(|p| p[0] <= v).min(last - 1);
                    let (a, b) = (ADX[i], ADX[i + 1]);
                    let t = (v - a[0]) / (b[0] - a[0]);
                    a[1] * (1.0 - t) + b[1] * t
                } else {
                    cmin(ADX_TOP, (100.0 / 55.0) * v - ADX_REF)
                }
            }
            (Curve::AdxDensity, true) => {
                let last = ADX.len() - 1;
                if v < ADX[0][1] {
                    let slope = (ADX[1][1] - ADX[0][1]) / (ADX[1][0] - ADX[0][0]);
                    ADX[0][0] - (ADX[0][1] - cmax(ADX_BOTTOM, v)) / slope
                } else if v <= ADX[last][1] {
                    let i = ADX[1..].partition_point(|p| p[1] <= v).min(last - 1);
                    let (a, b) = (ADX[i], ADX[i + 1]);
                    let t = (v - a[1]) / (b[1] - a[1]);
                    a[0] * (1.0 - t) + b[0] * t
                } else {
                    (cmin(ADX_TOP, v) + ADX_REF) * (55.0 / 100.0)
                }
            }
        }
    }
}

/// `FIXED_FUNCTION_ACES_GAMUT_COMP_13`, the ACES 1.3 reference gamut compression, in AP1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct GamutComp13 {
    /// thresholds for cyan, magenta and yellow
    pub threshold: [f32; 3],
    /// each distance's scale, so a distance at its limit lands on 1
    pub scale: [f32; 3],
    /// Distance to the inverse asymptote from 1, rounded once before the shader can reassociate it.
    pub limit_offset: [f32; 3],
    pub limit_tail: [f32; 3],
    pub power: f32,
    pub inverse: bool,
}

impl GamutComp13 {
    /// From OpenColorIO's parameters: the limits and thresholds for cyan, magenta and yellow, then the power.
    pub(crate) fn new(params: [f64; 7], inverse: bool) -> Self {
        let power = params[6];
        let threshold = [params[3], params[4], params[5]];
        let scale: [f64; 3] = std::array::from_fn(|i| {
            let width = params[i] - threshold[i];
            let headroom = 1.0 - threshold[i];
            width / ((headroom / width).powf(-power) - 1.0).powf(1.0 / power)
        });
        // Keep the rounding residual: adjacent input values can straddle the pole.
        let offset: [f64; 3] = std::array::from_fn(|i| scale[i] - (1.0 - threshold[i]));
        let limit_offset = offset.map(|x| x as f32);
        GamutComp13 {
            threshold: threshold.map(|v| v as f32),
            scale: scale.map(|v| v as f32),
            limit_offset,
            limit_tail: std::array::from_fn(|i| (offset[i] - f64::from(limit_offset[i])) as f32),
            power: power as f32,
            inverse,
        }
    }

    #[inline]
    pub(crate) fn apply(&self, p: &mut [f32; 3]) {
        let ach = cmax(p[0], cmax(p[1], p[2]));
        for c in 0..3 {
            p[c] = self.channel(p[c], ach, c);
        }
    }

    #[inline]
    fn channel(&self, val: f32, ach: f32, channel: usize) -> f32 {
        let thr = self.threshold[channel];
        let scale = self.scale[channel];
        if ach == 0.0 {
            return 0.0;
        }
        // the distance from the achromatic axis
        let dist = (ach - val) / ach.abs();
        if dist < thr {
            return val;
        }
        let power = self.power;
        let nd = (dist - thr) / scale;
        let compressed = if !self.inverse {
            thr + scale * nd / (1.0 + nd.powf(power)).powf(1.0 / power)
        } else if nd > 0.99 {
            // Test the gap before rounding dist can put the last interior sample outside.
            // For negative ach the distance starts at -1 instead of 1.
            let v = if ach < 0.0 { val - 2.0 * ach } else { val };
            let high = ach.abs().mul_add(self.limit_offset[channel], v);
            let gap = (high / ach.abs() + self.limit_tail[channel]) / scale;
            // OpenColorIO leaves distances beyond the inverse limit alone.
            if gap <= 0.0 {
                return val;
            }
            // Expand 1 - (1 - gap)^power through the cubic term. At power 1.2
            // and gap <= 0.01 the next term is below 1.3e-8 relative.
            let denom =
                power * gap * (1.0 - 0.5 * (power - 1.0) * gap * (1.0 - (power - 2.0) * gap / 3.0));
            thr + scale * nd / denom.powf(1.0 / power)
        } else {
            let p = nd.powf(power);
            thr + scale * (-(p / (p - 1.0))).powf(1.0 / power)
        };
        ach - compressed * ach.abs()
    }
}

/// `FIXED_FUNCTION_REC2100_SURROUND`: Rec.2100 RGB scaled by its luminance to a power, as BT.2100's HLG system
/// gamma; luminance is floored so near black is not gained up.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Surround {
    /// the power less 1, so `Y^power / Y` is `Y^this`
    pub exponent: f32,
    pub min_luminance: f32,
}

impl Surround {
    /// From OpenColorIO's parameter, the gamma (applied forward, its reciprocal inverse).
    pub(crate) fn new(gamma: f64, inverse: bool) -> Self {
        let gamma = gamma as f32;
        let (min_luminance, gamma) = if inverse {
            (1e-4f32.powf(gamma), 1.0 / gamma)
        } else {
            (1e-4, gamma)
        };
        Surround {
            exponent: gamma - 1.0,
            min_luminance,
        }
    }

    #[inline]
    pub(crate) fn apply(&self, p: &mut [f32; 3]) {
        let y = (0.2627 * p[0] + 0.6780 * p[1] + 0.0593 * p[2]).abs();
        let gain = cmax(self.min_luminance, y).powf(self.exponent);
        for v in p.iter_mut() {
            *v *= gain;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_curve_and_its_inverse_undo_each_other() {
        let codes = [0.0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 0.9, 1.0];
        for curve in [
            Curve::Pq,
            Curve::Hlg,
            Curve::CanonLog2,
            Curve::CanonLog3,
            Curve::AppleLog,
            Curve::AcesCc,
        ] {
            // the log side's codes to linear and back (PQ and HLG go the other way, so through their inverse)
            let (there, back) = match curve {
                Curve::Pq | Curve::Hlg => (true, false),
                _ => (false, true),
            };
            for &code in &codes {
                let lin = curve.apply(code, there, curve.ends());
                let again = curve.apply(lin, back, curve.ends());
                assert!(
                    (again - code).abs() < 2e-5,
                    "{curve:?}: {code} to {lin} and back to {again}"
                );
            }
        }
        for d in [-0.3, -0.19, 0.0, 0.03, 0.3, 0.6, 1.5] {
            let ends = Curve::AdxDensity.ends();
            let e = Curve::AdxDensity.apply(d, false, ends);
            let again = Curve::AdxDensity.apply(e, true, ends);
            assert!(
                (again - d).abs() < 1e-5,
                "ADX {d} to {e} and back to {again}"
            );
        }
    }

    #[test]
    fn the_constants_worked_out_by_hand_are_the_formulas() {
        let a = 0.17883277f64;
        let c = a * 4f64.ln() + 0.5 - a * (4.0 * a).ln();
        assert!((HLG[2] as f64 - c).abs() < 1e-7, "{c}");
        assert!(
            (ADX_REF as f64 - ((7120.0 - 1520.0) / 8000.0 * (100.0 / 55.0) - 0.18f64.log10()))
                .abs()
                < 1e-6
        );
        // the two halves of HLG meet at the break
        let [a, b, c, brk] = HLG;
        assert!((brk.sqrt() - (a * (brk - b).ln() + c)).abs() < 1e-6);
    }

    #[test]
    fn seeded_gamut_inverse_matches_the_unexpanded_curve() {
        let params = [1.147, 1.264, 1.312, 0.815, 0.803, 0.88, 1.2];
        let inv = GamutComp13::new(params, true);
        let forward = GamutComp13::new(params, false);
        let mut seed = 2363_u32;
        let mut random = || {
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            f64::from(seed) / f64::from(u32::MAX)
        };
        for i in 0..3 {
            let t = params[3 + i];
            let width = params[i] - t;
            let power = params[6];
            let scale = width / (((width / (1.0 - t)).powf(power) - 1.0).powf(1.0 / power));
            let check = |v: f32, a: f32| {
                // Evaluate the original inverse in f64 on the exact input pair, including
                // the discontinuous pass-through beyond the asymptote.
                let ach = f64::from(a);
                let n = ((ach - f64::from(v)) / ach.abs() - t) / scale;
                let expected = if (0.0..1.0).contains(&n) {
                    ach - ach.abs() * (t + scale * (n.powf(-power) - 1.0).powf(-1.0 / power))
                } else {
                    f64::from(v)
                };
                let got = inv.channel(v, a, i);
                let err = (f64::from(got) - expected).abs() / expected.abs().max(ach.abs());
                assert!(
                    err <= 2e-4,
                    "channel {i} v={v:?} a={a:?} n={n} got={got} reference={expected} error={err}"
                );
                if n < 1.0 {
                    let back = forward.channel(got, a, i);
                    assert!(
                        (back - v).abs() <= 2e-4 * a.abs(),
                        "{i} {a} {v} -> {got} -> {back}"
                    );
                }
                (f64::from(got), expected)
            };
            // Former failures just below the old switch, at a negative peak and one
            // rounded input inside the asymptote.
            check([-0.14230187, -0.088651836, -0.02667457][i], 1.0);
            check([-2.1422691, -2.0889096, -2.0268068][i], -1.0);
            for _ in 0..128 {
                let a = (2.0_f64.powf(28.0 * random() - 14.0)
                    * if random() < 0.5 { -1.0 } else { 1.0 }) as f32;
                for n in [
                    0.0,
                    0.99,
                    0.999,
                    1.0,
                    random(),
                    1.0 - 10.0_f64.powf(-7.0 * random()),
                ] {
                    let v = (f64::from(a) - f64::from(a.abs()) * (t + scale * n)) as f32;
                    let (left, lo) = check(v.next_down(), a);
                    check(v, a);
                    let (right, hi) = check(v.next_up(), a);
                    if n == 0.99 || n == 0.999 {
                        assert!(
                            // The curve itself is steep. Compare the step with the actual f64 slope.
                            ((right - left) - (hi - lo)).abs() <= 2e-4 * lo.abs(),
                            "jump at {n}: {left} {right}"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn gamut_inverse_stays_finite_at_the_limit_and_leaves_larger_distances_alone() {
        let inv = GamutComp13::new([1.147, 1.264, 1.312, 0.815, 0.803, 0.88, 1.2], true);
        for (i, offset) in inv.limit_offset.into_iter().enumerate() {
            let edge = -offset;
            assert!(inv.channel(edge, 1.0, i).is_finite());
            let outside = edge - 0.0001;
            assert!((inv.channel(outside, 1.0, i) - outside).abs() < 1e-6);
            assert!(inv.channel(edge + 0.00001, 1.0, i) < -1.0);
        }
    }

    #[test]
    fn gamut_compression_keeps_colours_inside_its_threshold_and_undoes_itself() {
        let gc = GamutComp13::new([1.147, 1.264, 1.312, 0.815, 0.803, 0.88, 1.2], false);
        let inv = GamutComp13::new([1.147, 1.264, 1.312, 0.815, 0.803, 0.88, 1.2], true);
        let mut inside = [0.5, 0.4, 0.3];
        gc.apply(&mut inside);
        assert_eq!(inside, [0.5, 0.4, 0.3]);
        let mut out = [1.0, -0.1, 0.05];
        gc.apply(&mut out);
        assert!(out[1] > -0.1 && out[1] < 0.2, "{out:?}");
        inv.apply(&mut out);
        assert!(
            (out[1] + 0.1).abs() < 1e-5 && (out[2] - 0.05).abs() < 1e-5,
            "{out:?}"
        );
    }
}
