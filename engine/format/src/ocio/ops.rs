//! The operations a colour configuration's transforms turn into, evaluated on the CPU in single precision as
//! OpenColorIO's own CPU processor evaluates them (its `GammaOp`, `LogOp`, `CDLOp`, `RangeOp`, `MatrixOffsetOp`,
//! `Lut1DOp` and `Lut3DOp` renderers, the exact ones rather than the fast approximations of its SSE paths). Each
//! works on red, green and blue only: MOGA never lets a colour transform change alpha (docs/decisions/colour.md#ocio).
//!
//! The renderers' arithmetic (their constants, clamps and order of operations) follows OpenColorIO's and the `ocio`
//! crate's port of it: Copyright Contributors to the OpenColorIO Project, and Copyright (c) 2026 Philippe Llerena,
//! under the BSD-3-Clause licence (<https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/LICENSE>),
//! credited in the Studio's licences (scripts/studio-licenses.ts).

use super::aces2::output::Output;
use super::config::Fixed;
use super::fixed::{Curve, GamutComp13, Surround};
use super::{Error, ErrorCode};
use std::sync::Arc;

/// One step of a processor.
#[derive(Clone, Debug)]
pub(crate) enum Op {
    /// `m · rgb + offset`, the matrix built in double precision and applied in single, as OpenColorIO does.
    Matrix {
        m: [[f32; 3]; 3],
        offset: [f32; 3],
        fused: bool,
    },
    /// `ExponentTransform`: a power per channel; what happens below 0 is `negative`.
    Power {
        exponent: [f32; 3],
        negative: Negative,
    },
    /// `ExponentWithLinearTransform`: a power with a linear segment near black (sRGB's and BT.1886's shape).
    Moncurve {
        params: [Moncurve; 3],
        decode: bool,
        mirror: bool,
    },
    /// `LogTransform`, `LogAffineTransform` and `LogCameraTransform`.
    Log(Logarithm),
    /// `CDLTransform`, ASC v1.2.
    Cdl {
        slope: [f32; 3],
        offset: [f32; 3],
        power: [f32; 3],
        saturation: f32,
        reverse: bool,
        clamp: bool,
    },
    /// `RangeTransform`.
    Range(Range),
    Lut1d(Lut1d),
    Lut1dInverse(Lut1dInverse),
    Lut3d {
        lut: Lut3d,
        tetrahedral: bool,
    },
    /// A built-in curve ([`Curve`]) per channel.
    Curve {
        curve: Curve,
        inverse: bool,
        /// [`Curve::ends`]
        ends: [f32; 2],
    },
    /// The ACES 1.3 reference gamut compression.
    GamutComp13(GamutComp13),
    /// BT.2100's surround: RGB gained by its luminance to a power.
    Surround(Surround),
    /// The ACES 2.0 display rendering, with its tables.
    Aces2Output(Arc<Output>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Negative {
    /// 0 below 0 (OpenColorIO's default for `ExponentTransform`).
    Clamp,
    /// Mirrored about 0.
    Mirror,
    /// Values below 0 pass unchanged.
    PassThru,
}

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Moncurve {
    gamma: f32,
    offset: f32,
    break_point: f32,
    slope: f32,
    scale: f32,
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Logarithm {
    Log {
        scale: f32,
    },
    AntiLog {
        log2_base: f32,
    },
    LinToLog {
        m: [f32; 3],
        b: [f32; 3],
        klog: [f32; 3],
        kb: [f32; 3],
    },
    LogToLin {
        kinv: [f32; 3],
        minuskb: [f32; 3],
        minusb: [f32; 3],
        minv: [f32; 3],
    },
    CameraLinToLog {
        m: [f32; 3],
        b: [f32; 3],
        klog: [f32; 3],
        kb: [f32; 3],
        linb: [f32; 3],
        slope: [f32; 3],
        offset: [f32; 3],
    },
    CameraLogToLin {
        kinv: [f32; 3],
        minuskb: [f32; 3],
        minusb: [f32; 3],
        minv: [f32; 3],
        logb: [f32; 3],
        slope_inv: [f32; 3],
        minus_offset: [f32; 3],
    },
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Range {
    ScaleMinMax {
        scale: f32,
        offset: f32,
        lower: f32,
        upper: f32,
    },
    MinMax {
        lower: f32,
        upper: f32,
    },
    Min {
        lower: f32,
    },
    Max {
        upper: f32,
    },
    /// A non-clamping range is a scale and offset.
    Scale {
        scale: f32,
        offset: f32,
    },
}

/// A 1D table, interleaved RGB.
#[derive(Clone, Debug)]
pub(crate) struct Lut1d {
    luts: Arc<[Vec<f32>; 3]>,
}

/// A 1D table read backwards: each channel's table rises strictly.
#[derive(Clone, Debug)]
pub(crate) struct Lut1dInverse {
    luts: Arc<[Vec<f32>; 3]>,
}

/// A 3D table, blue-fastest (`3 * (b + dim * (g + dim * r))`), as OpenColorIO stores it.
#[derive(Clone, Debug)]
pub(crate) struct Lut3d {
    values: Arc<Vec<f32>>,
    dim: usize,
}

/// `std::max(a, b)`: `a` when `b` is NaN.
#[inline]
fn cmax(a: f32, b: f32) -> f32 {
    if a < b { b } else { a }
}

/// OpenColorIO's `Clamp`: NaN becomes the lower bound.
#[inline]
fn clamp(v: f32, lo: f32, hi: f32) -> f32 {
    if v > lo {
        if v < hi { v } else { hi }
    } else {
        lo
    }
}

/// A NaN in a table becomes 0, an infinity the largest finite value (OpenColorIO's `SanitizeFloat`).
fn sanitize(v: f32) -> f32 {
    if v.is_nan() {
        0.0
    } else if v.is_infinite() {
        f32::MAX.copysign(v)
    } else {
        v
    }
}

impl Lut1d {
    /// A table from rows of red, green and blue.
    pub(crate) fn new(rgb: &[f32]) -> Self {
        let channel = |c: usize| {
            rgb.as_chunks::<3>()
                .0
                .iter()
                .map(|p| sanitize(p[c]))
                .collect::<Vec<f32>>()
        };
        Lut1d {
            luts: Arc::new([channel(0), channel(1), channel(2)]),
        }
    }

    /// The same table to read backwards, when every channel rises strictly (OpenColorIO also inverts flat and
    /// falling tables; MOGA asks for a forward table instead).
    pub(crate) fn inverted(&self) -> Option<Lut1dInverse> {
        self.luts
            .iter()
            .all(|l| l.windows(2).all(|w| w[1] > w[0]))
            .then(|| Lut1dInverse {
                luts: self.luts.clone(),
            })
    }

    #[inline]
    fn at(&self, c: usize, v: f32) -> f32 {
        let lut = &self.luts[c];
        let last = lut.len() as f32 - 1.0;
        // NaN becomes 0, as `std::min(std::max(0, idx), last)` makes it.
        let idx = {
            let i = cmax(0.0, last * v);
            if i < last { i } else { last }
        };
        let (low, high) = (idx.floor() as usize, idx.ceil() as usize);
        // Weighted from the high end, as OpenColorIO does, so a whole index gives the entry itself.
        let delta = high as f32 - idx;
        lerp(lut[high], lut[low], delta)
    }
}

/// OpenColorIO's `lerpf(a, b, z)`: `(b - a) * z + a`.
#[inline]
fn lerp(a: f32, b: f32, z: f32) -> f32 {
    (b - a) * z + a
}

impl Lut1dInverse {
    #[inline]
    fn at(&self, c: usize, v: f32) -> f32 {
        let lut = &self.luts[c];
        let end = lut.len() - 1;
        let cv = {
            let lo = cmax(v, lut[0]);
            if lut[end] < lo { lut[end] } else { lo }
        };
        // The first entry not below cv, less one unless it is the first.
        let mut low = lut[..end].partition_point(|&x| x < cv);
        low = low.saturating_sub(1);
        let high = (low + 1).min(end);
        let delta = if lut[high] > lut[low] {
            (cv - lut[low]) / (lut[high] - lut[low])
        } else {
            0.0
        };
        (low as f32 + delta) * (1.0 / end as f32)
    }
}

impl Lut3d {
    /// A table from rows in a `.cube` file's order, red fastest.
    pub(crate) fn from_red_fastest(dim: usize, rows: &[f32]) -> Self {
        let mut values = vec![0.0f32; dim * dim * dim * 3];
        for b in 0..dim {
            for g in 0..dim {
                for r in 0..dim {
                    let from = 3 * (r + dim * (g + dim * b));
                    let to = 3 * (b + dim * (g + dim * r));
                    for k in 0..3 {
                        values[to + k] = sanitize(rows[from + k]);
                    }
                }
            }
        }
        Lut3d {
            values: Arc::new(values),
            dim,
        }
    }

    fn apply(&self, p: &mut [f32; 3], tetrahedral: bool) {
        let dim = self.dim;
        let step = dim as f32 - 1.0;
        let lut = &self.values[..];
        let idx = [
            clamp(p[0] * step, 0.0, step),
            clamp(p[1] * step, 0.0, step),
            clamp(p[2] * step, 0.0, step),
        ];
        let low = idx.map(|i| i.floor() as usize);
        let high = idx.map(|i| i.ceil() as usize);
        let (fx, fy, fz) = (
            idx[0] - low[0] as f32,
            idx[1] - low[1] as f32,
            idx[2] - low[2] as f32,
        );
        let at = |r: usize, g: usize, b: usize| 3 * (b + dim * (g + dim * r));
        let n000 = at(low[0], low[1], low[2]);
        let n100 = at(high[0], low[1], low[2]);
        let n010 = at(low[0], high[1], low[2]);
        let n001 = at(low[0], low[1], high[2]);
        let n110 = at(high[0], high[1], low[2]);
        let n101 = at(high[0], low[1], high[2]);
        let n011 = at(low[0], high[1], high[2]);
        let n111 = at(high[0], high[1], high[2]);
        *p = if tetrahedral {
            let (w, c) = if fx > fy {
                if fy > fz {
                    ([1.0 - fx, fx - fy, fy - fz, fz], [n000, n100, n110, n111])
                } else if fx > fz {
                    ([1.0 - fx, fx - fz, fz - fy, fy], [n000, n100, n101, n111])
                } else {
                    ([1.0 - fz, fz - fx, fx - fy, fy], [n000, n001, n101, n111])
                }
            } else if fz > fy {
                ([1.0 - fz, fz - fy, fy - fx, fx], [n000, n001, n011, n111])
            } else if fz > fx {
                ([1.0 - fy, fy - fz, fz - fx, fx], [n000, n010, n011, n111])
            } else {
                ([1.0 - fy, fy - fx, fx - fz, fz], [n000, n010, n110, n111])
            };
            std::array::from_fn(|k| {
                w[0] * lut[c[0] + k]
                    + w[1] * lut[c[1] + k]
                    + w[2] * lut[c[2] + k]
                    + w[3] * lut[c[3] + k]
            })
        } else {
            let v = |n: usize| [lut[n], lut[n + 1], lut[n + 2]];
            let mix = |a: [f32; 3], b: [f32; 3], z: f32| {
                std::array::from_fn::<f32, 3, _>(|k| lerp(a[k], b[k], z))
            };
            let g1 = mix(mix(v(n000), v(n001), fz), mix(v(n010), v(n011), fz), fy);
            let g2 = mix(mix(v(n100), v(n101), fz), mix(v(n110), v(n111), fz), fy);
            mix(g1, g2, fx)
        };
    }
}

/// The forward moncurve's coefficients from `[gamma, offset]` (OpenColorIO's `ComputeParamsFwd`).
fn moncurve_decode(gamma: f64, offset: f64) -> Moncurve {
    let gamma = if gamma < 1.0 + 1e-6 {
        1.0 + 1e-6
    } else {
        gamma
    };
    let offset = if offset < 1e-6 { 1e-6 } else { offset };
    let a = (gamma - 1.0) / offset;
    let b = offset * gamma / ((gamma - 1.0) * (1.0 + offset));
    Moncurve {
        gamma: gamma as f32,
        offset: (offset / (1.0 + offset)) as f32,
        break_point: (offset / (gamma - 1.0)) as f32,
        slope: (a * b.powf(gamma)) as f32,
        scale: (1.0 / (1.0 + offset)) as f32,
    }
}

/// The reverse moncurve's (`ComputeParamsRev`).
fn moncurve_encode(gamma: f64, offset: f64) -> Moncurve {
    let gamma = if gamma < 1.0 + 1e-6 {
        1.0 + 1e-6
    } else {
        gamma
    };
    let offset = if offset < 1e-6 { 1e-6 } else { offset };
    let brk = (offset * gamma / ((gamma - 1.0) * (1.0 + offset))).powf(gamma);
    let a = (gamma - 1.0) / offset;
    let b = (1.0 + offset) / gamma;
    Moncurve {
        gamma: (1.0 / gamma) as f32,
        offset: offset as f32,
        break_point: brk as f32,
        slope: (a.powf(gamma - 1.0) * b.powf(gamma)) as f32,
        scale: (1.0 + offset) as f32,
    }
}

/// A 3 × 3 matrix's inverse, in double precision; None when it has none.
fn invert(m: [[f64; 3]; 3]) -> Option<[[f64; 3]; 3]> {
    let c = |i: usize, j: usize| {
        let (a, b) = ((i + 1) % 3, (i + 2) % 3);
        let (x, y) = ((j + 1) % 3, (j + 2) % 3);
        m[a][x] * m[b][y] - m[a][y] * m[b][x]
    };
    let det = m[0][0] * c(0, 0) + m[0][1] * c(0, 1) + m[0][2] * c(0, 2);
    if det.abs() < 1e-12 {
        return None;
    }
    // the inverse is the adjugate (the cofactors transposed) over the determinant
    Some(std::array::from_fn(|i| {
        std::array::from_fn(|j| c(j, i) / det)
    }))
}

impl Op {
    pub(crate) fn matrix(m: [[f64; 3]; 3], offset: [f64; 3]) -> Op {
        Op::Matrix {
            m: m.map(|r| r.map(|v| v as f32)),
            offset: offset.map(|v| v as f32),
            fused: false,
        }
    }

    /// The matrix that undoes `m · rgb + offset`: `m⁻¹ · (rgb − offset)`.
    pub(crate) fn matrix_inverse(m: [[f64; 3]; 3], offset: [f64; 3]) -> Result<Op, Error> {
        let inv = invert(m).ok_or_else(|| {
            Error::new(
                ErrorCode::Unsupported,
                "a MatrixTransform used inverted has no inverse (its determinant is 0)".into(),
            )
        })?;
        let off: [f64; 3] = std::array::from_fn(|i| {
            -(inv[i][0] * offset[0] + inv[i][1] * offset[1] + inv[i][2] * offset[2])
        });
        Ok(Op::matrix(inv, off))
    }

    pub(crate) fn power(exponent: [f64; 3], negative: Negative, inverse: bool) -> Op {
        Op::Power {
            exponent: exponent.map(|v| (if inverse { 1.0 / v } else { v }) as f32),
            negative,
        }
    }

    /// `ExponentWithLinearTransform`: forward decodes (`((x + offset) / (1 + offset))^gamma` above the break).
    pub(crate) fn moncurve(gamma: [f64; 3], offset: [f64; 3], mirror: bool, inverse: bool) -> Op {
        let params = std::array::from_fn(|c| {
            if inverse {
                moncurve_encode(gamma[c], offset[c])
            } else {
                moncurve_decode(gamma[c], offset[c])
            }
        });
        Op::Moncurve {
            params,
            decode: !inverse,
            mirror,
        }
    }

    /// `LogTransform`: forward is `log_base(x)`.
    pub(crate) fn log(base: f64, inverse: bool) -> Op {
        let (log2, log10) = (base == 2.0, base == 10.0);
        Op::Log(match (inverse, log2, log10) {
            (false, true, _) => Logarithm::Log { scale: 1.0 },
            (true, true, _) => Logarithm::AntiLog { log2_base: 1.0 },
            (false, _, true) => Logarithm::Log {
                scale: std::f64::consts::LOG10_2 as f32,
            },
            (true, _, true) => Logarithm::AntiLog {
                log2_base: std::f64::consts::LOG2_10 as f32,
            },
            (false, _, _) => Logarithm::Log {
                scale: 1.0 / (base as f32).log2(),
            },
            (true, _, _) => Logarithm::AntiLog {
                log2_base: (base as f32).log2(),
            },
        })
    }

    /// `LogAffineTransform` and `LogCameraTransform` (a camera when `lin_break` is given); forward is lin to log.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn log_affine(
        base: f64,
        log_slope: [f64; 3],
        log_offset: [f64; 3],
        lin_slope: [f64; 3],
        lin_offset: [f64; 3],
        camera: Option<([f64; 3], Option<[f64; 3]>)>,
        inverse: bool,
    ) -> Op {
        let base32 = base as f32;
        let f = |a: [f64; 3]| a.map(|v| v as f32);
        if let Some((lin_break, linear_slope)) = camera {
            let log2_base = base32.log2();
            let slope: [f32; 3] = std::array::from_fn(|i| match linear_slope {
                Some(s) => s[i] as f32,
                None => {
                    (log_slope[i] * lin_slope[i]
                        / ((lin_slope[i] * lin_break[i] + lin_offset[i]) * (base32 as f64).ln()))
                        as f32
                }
            });
            // OpenColorIO's Linux builds take this logarithm in double precision (libstdc++'s `log2(double)`):
            // the reference figures (test/fixtures/colour-config/reference.json) come from its Linux wheel.
            let logb: [f32; 3] = std::array::from_fn(|i| {
                let lin = (lin_slope[i] * lin_break[i] + lin_offset[i]) as f32;
                let b = (lin as f64).log2() as f32;
                (b as f64 * (log_slope[i] as f32 as f64 / (base32 as f64).log2())) as f32
                    + log_offset[i] as f32
            });
            let offset: [f32; 3] =
                std::array::from_fn(|i| logb[i] - slope[i] * lin_break[i] as f32);
            return Op::Log(if inverse {
                Logarithm::CameraLogToLin {
                    kinv: std::array::from_fn(|i| log2_base / log_slope[i] as f32),
                    minuskb: f(log_offset).map(|v| -v),
                    minusb: f(lin_offset).map(|v| -v),
                    minv: f(lin_slope).map(|v| 1.0 / v),
                    logb,
                    slope_inv: slope.map(|v| 1.0 / v),
                    minus_offset: offset.map(|v| -v),
                }
            } else {
                Logarithm::CameraLinToLog {
                    m: f(lin_slope),
                    b: f(lin_offset),
                    klog: std::array::from_fn(|i| (log_slope[i] / log2_base as f64) as f32),
                    kb: f(log_offset),
                    linb: f(lin_break),
                    slope,
                    offset,
                }
            });
        }
        Op::Log(if inverse {
            Logarithm::LogToLin {
                kinv: std::array::from_fn(|i| base32.log2() / log_slope[i] as f32),
                minuskb: f(log_offset).map(|v| -v),
                minusb: f(lin_offset).map(|v| -v),
                minv: f(lin_slope).map(|v| 1.0 / v),
            }
        } else {
            let log2_base = base32.log2() as f64;
            Logarithm::LinToLog {
                m: f(lin_slope),
                b: f(lin_offset),
                klog: std::array::from_fn(|i| (log_slope[i] / log2_base) as f32),
                kb: f(log_offset),
            }
        })
    }

    /// `CDLTransform`; `clamp` is the ASC style (OpenColorIO's default), not `noclamp`.
    pub(crate) fn cdl(
        slope: [f64; 3],
        offset: [f64; 3],
        power: [f64; 3],
        saturation: f64,
        clamp: bool,
        inverse: bool,
    ) -> Op {
        // OpenColorIO's reverse CDL divides by at least 0.01
        let rcp = |v: f32| 1.0 / if v < 1e-2 { 1e-2 } else { v };
        if inverse {
            Op::Cdl {
                slope: slope.map(|v| rcp(v as f32)),
                offset: offset.map(|v| -v as f32),
                power: power.map(|v| rcp(v as f32)),
                saturation: rcp(saturation as f32),
                reverse: true,
                clamp,
            }
        } else {
            Op::Cdl {
                slope: slope.map(|v| v as f32),
                offset: offset.map(|v| v as f32),
                power: power.map(|v| v as f32),
                saturation: saturation as f32,
                reverse: false,
                clamp,
            }
        }
    }

    /// `RangeTransform` (bounds are in, then out; None where the config leaves one out).
    pub(crate) fn range(
        min: Option<(f64, f64)>,
        max: Option<(f64, f64)>,
        clamping: bool,
        inverse: bool,
    ) -> Result<Op, Error> {
        let swap = |b: Option<(f64, f64)>| b.map(|(i, o)| if inverse { (o, i) } else { (i, o) });
        let (min, max) = (swap(min), swap(max));
        let unsupported = |why: &str| {
            Err(Error::new(
                ErrorCode::Unsupported,
                format!("a RangeTransform {why}"),
            ))
        };
        Ok(Op::Range(match (min, max) {
            (None, None) => return unsupported("sets neither a minimum nor a maximum"),
            (Some(_), None) | (None, Some(_)) if !clamping => {
                return unsupported("that does not clamp needs both a minimum and a maximum");
            }
            (Some((_, lo)), None) => Range::Min { lower: lo as f32 },
            (None, Some((_, hi))) => Range::Max { upper: hi as f32 },
            (Some((min_in, min_out)), Some((max_in, max_out))) => {
                if min_in > max_in || min_out > max_out {
                    return unsupported("may not swap its minimum and maximum");
                }
                let denom = max_in - min_in;
                if denom.abs() < 1e-6 {
                    return unsupported("needs its maximum input above its minimum input");
                }
                let scale = (max_out - min_out) / denom;
                let offset = min_out - scale * min_in;
                let scales =
                    offset.abs() > 1e-6 || (scale - 1.0).abs() > 1e-6 * scale.abs().max(1.0);
                match (clamping, scales) {
                    (false, _) => Range::Scale {
                        scale: scale as f32,
                        offset: offset as f32,
                    },
                    (true, false) => Range::MinMax {
                        lower: min_out as f32,
                        upper: max_out as f32,
                    },
                    (true, true) => Range::ScaleMinMax {
                        scale: scale as f32,
                        offset: offset as f32,
                        lower: min_out as f32,
                        upper: max_out as f32,
                    },
                }
            }
        }))
    }

    /// A built-in transform's curve or fixed function.
    pub(crate) fn fixed(function: Fixed, inverse: bool) -> Result<Op, Error> {
        Ok(match function {
            Fixed::Curve(curve) => Op::Curve {
                curve,
                inverse,
                ends: curve.ends(),
            },
            Fixed::GamutComp13(params) => Op::GamutComp13(GamutComp13::new(params, inverse)),
            Fixed::Surround(gamma) => Op::Surround(Surround::new(gamma, inverse)),
            Fixed::Aces2Output(params) => {
                Op::Aces2Output(Arc::new(Output::new(params, inverse).ok_or_else(|| {
                    unsupported(
                        "an ACES 2.0 output transform",
                        "has limiting primaries with no inverse matrix",
                    )
                })?))
            }
        })
    }

    /// The op applied to one colour (red, green, blue; alpha is never touched).
    #[inline]
    pub(crate) fn apply(&self, p: &mut [f32; 3]) {
        match self {
            Op::Matrix { m, offset, fused } => {
                let v = *p;
                for i in 0..3 {
                    let [r, g, b] = m[i];
                    let dot = if *fused {
                        b.mul_add(v[2], g.mul_add(v[1], r * v[0]))
                    } else {
                        r * v[0] + g * v[1] + b * v[2]
                    };
                    p[i] = dot + offset[i];
                }
            }
            Op::Power { exponent, negative } => {
                for c in 0..3 {
                    p[c] = match negative {
                        Negative::Clamp => cmax(0.0, p[c]).powf(exponent[c]),
                        Negative::Mirror => 1.0f32.copysign(p[c]) * p[c].abs().powf(exponent[c]),
                        Negative::PassThru if p[c] > 0.0 => p[c].powf(exponent[c]),
                        Negative::PassThru => p[c],
                    };
                }
            }
            Op::Moncurve {
                params,
                decode,
                mirror,
            } => {
                for c in 0..3 {
                    let r = &params[c];
                    let sign = if *mirror { 1.0f32.copysign(p[c]) } else { 1.0 };
                    let x = if *mirror { p[c].abs() } else { p[c] };
                    let curve = if *decode {
                        (x * r.scale + r.offset).powf(r.gamma)
                    } else {
                        x.powf(r.gamma) * r.scale - r.offset
                    };
                    p[c] = sign
                        * if x <= r.break_point {
                            x * r.slope
                        } else {
                            curve
                        };
                }
            }
            Op::Log(log) => log.apply(p),
            Op::Cdl {
                slope,
                offset,
                power,
                saturation,
                reverse,
                clamp: clamping,
            } => {
                let clamp01 = |p: &mut [f32; 3]| {
                    for v in p.iter_mut() {
                        *v = clamp(*v, 0.0, 1.0);
                    }
                };
                let pow = |p: &mut [f32; 3]| {
                    if *clamping {
                        clamp01(p);
                        for c in 0..3 {
                            p[c] = p[c].powf(power[c]);
                        }
                    } else {
                        for c in 0..3 {
                            let v = p[c];
                            p[c] = if v.is_nan() {
                                0.0
                            } else if v < 0.0 {
                                v
                            } else {
                                v.powf(power[c])
                            };
                        }
                    }
                };
                let sat = |p: &mut [f32; 3]| {
                    let luma = p[0] * 0.2126 + p[1] * 0.7152 + p[2] * 0.0722;
                    for v in p.iter_mut() {
                        *v = luma + saturation * (*v - luma);
                    }
                };
                if !reverse {
                    for c in 0..3 {
                        p[c] = p[c] * slope[c] + offset[c];
                    }
                    pow(p);
                    sat(p);
                    if *clamping {
                        clamp01(p);
                    }
                } else {
                    if *clamping {
                        clamp01(p);
                    }
                    sat(p);
                    pow(p);
                    for c in 0..3 {
                        p[c] = (p[c] + offset[c]) * slope[c];
                    }
                    if *clamping {
                        clamp01(p);
                    }
                }
            }
            Op::Range(r) => {
                for v in p.iter_mut() {
                    *v = match *r {
                        Range::ScaleMinMax {
                            scale,
                            offset,
                            lower,
                            upper,
                        } => clamp(*v * scale + offset, lower, upper),
                        Range::MinMax { lower, upper } => clamp(*v, lower, upper),
                        Range::Min { lower } => cmax(lower, *v),
                        Range::Max { upper } => {
                            if *v < upper {
                                *v
                            } else {
                                upper
                            }
                        }
                        Range::Scale { scale, offset } => *v * scale + offset,
                    };
                }
            }
            Op::Lut1d(l) => *p = [l.at(0, p[0]), l.at(1, p[1]), l.at(2, p[2])],
            Op::Lut1dInverse(l) => *p = [l.at(0, p[0]), l.at(1, p[1]), l.at(2, p[2])],
            Op::Lut3d { lut, tetrahedral } => lut.apply(p, *tetrahedral),
            Op::Curve {
                curve,
                inverse,
                ends,
            } => {
                for v in p.iter_mut() {
                    *v = curve.apply(*v, *inverse, *ends);
                }
            }
            Op::GamutComp13(g) => g.apply(p),
            Op::Surround(s) => s.apply(p),
            Op::Aces2Output(o) => o.apply(p),
        }
    }
}

impl Logarithm {
    #[inline]
    fn apply(&self, p: &mut [f32; 3]) {
        const MIN: f32 = f32::MIN_POSITIVE;
        match *self {
            Logarithm::Log { scale } => {
                for v in p.iter_mut() {
                    *v = cmax(MIN, *v).log2() * scale;
                }
            }
            Logarithm::AntiLog { log2_base } => {
                for v in p.iter_mut() {
                    *v = (*v * log2_base).exp2();
                }
            }
            Logarithm::LinToLog { m, b, klog, kb } => {
                for i in 0..3 {
                    p[i] = cmax(MIN, p[i] * m[i] + b[i]).log2() * klog[i] + kb[i];
                }
            }
            Logarithm::LogToLin {
                kinv,
                minuskb,
                minusb,
                minv,
            } => {
                for i in 0..3 {
                    p[i] = (((p[i] + minuskb[i]) * kinv[i]).exp2() + minusb[i]) * minv[i];
                }
            }
            Logarithm::CameraLinToLog {
                m,
                b,
                klog,
                kb,
                linb,
                slope,
                offset,
            } => {
                for i in 0..3 {
                    let x = p[i];
                    p[i] = if x < linb[i] {
                        slope[i] * x + offset[i]
                    } else {
                        cmax(MIN, x * m[i] + b[i]).log2() * klog[i] + kb[i]
                    };
                }
            }
            Logarithm::CameraLogToLin {
                kinv,
                minuskb,
                minusb,
                minv,
                logb,
                slope_inv,
                minus_offset,
            } => {
                for i in 0..3 {
                    let x = p[i];
                    p[i] = if x < logb[i] {
                        slope_inv[i] * (x + minus_offset[i])
                    } else {
                        (((x + minuskb[i]) * kinv[i]).exp2() + minusb[i]) * minv[i]
                    };
                }
            }
        }
    }
}

/// The kinds of a GPU program's op, the first number of its header texel (`colour.wgsl` `ocio_run` reads them).
pub(crate) mod kind {
    pub const MATRIX: f32 = 1.0;
    pub const POWER: f32 = 2.0;
    pub const MONCURVE: f32 = 3.0;
    pub const LOG: f32 = 4.0;
    pub const CDL: f32 = 5.0;
    pub const RANGE: f32 = 6.0;
    pub const LUT1D: f32 = 7.0;
    pub const LUT1D_INVERSE: f32 = 8.0;
    pub const LUT3D: f32 = 9.0;
    pub const CURVE: f32 = 10.0;
    pub const GAMUT_COMP_13: f32 = 11.0;
    pub const SURROUND: f32 = 12.0;
    pub const ACES2_OUTPUT: f32 = 13.0;
}

impl Op {
    /// The op as texels of a GPU program ([`super::Processor::program`]): a header `(kind, flags, scalar, length)`,
    /// then `length` texels of its numbers and any table, which the shader reads with the same arithmetic as
    /// [`Op::apply`]. Numbers are f32 as here; whole numbers (kinds, flags, sizes) are exact in f32.
    pub(crate) fn encode(&self, out: &mut Vec<[f32; 4]>) {
        let v3 = |a: [f32; 3]| [a[0], a[1], a[2], 0.0];
        let mut op = |kind: f32, flags: f32, scalar: f32, body: Vec<[f32; 4]>| {
            out.push([kind, flags, scalar, body.len() as f32]);
            out.extend(body);
        };
        match self {
            Op::Matrix { m, offset, .. } => op(
                kind::MATRIX,
                0.0,
                0.0,
                (0..3)
                    .map(|i| [m[i][0], m[i][1], m[i][2], offset[i]])
                    .collect(),
            ),
            Op::Power { exponent, negative } => {
                let flags = match negative {
                    Negative::Clamp => 0.0,
                    Negative::Mirror => 1.0,
                    Negative::PassThru => 2.0,
                };
                op(kind::POWER, flags, 0.0, vec![v3(*exponent)])
            }
            Op::Moncurve {
                params,
                decode,
                mirror,
            } => {
                let col = |f: fn(&Moncurve) -> f32| v3(std::array::from_fn(|c| f(&params[c])));
                op(
                    kind::MONCURVE,
                    (*decode as u8 + 2 * *mirror as u8) as f32,
                    0.0,
                    vec![
                        col(|r| r.gamma),
                        col(|r| r.offset),
                        col(|r| r.break_point),
                        col(|r| r.slope),
                        col(|r| r.scale),
                    ],
                )
            }
            Op::Log(log) => {
                let (flags, scalar, body): (f32, f32, Vec<[f32; 3]>) = match *log {
                    Logarithm::Log { scale } => (0.0, scale, vec![]),
                    Logarithm::AntiLog { log2_base } => (1.0, log2_base, vec![]),
                    Logarithm::LinToLog { m, b, klog, kb } => (2.0, 0.0, vec![m, b, klog, kb]),
                    Logarithm::LogToLin {
                        kinv,
                        minuskb,
                        minusb,
                        minv,
                    } => (3.0, 0.0, vec![kinv, minuskb, minusb, minv]),
                    Logarithm::CameraLinToLog {
                        m,
                        b,
                        klog,
                        kb,
                        linb,
                        slope,
                        offset,
                    } => (4.0, 0.0, vec![m, b, klog, kb, linb, slope, offset]),
                    Logarithm::CameraLogToLin {
                        kinv,
                        minuskb,
                        minusb,
                        minv,
                        logb,
                        slope_inv,
                        minus_offset,
                    } => (
                        5.0,
                        0.0,
                        vec![kinv, minuskb, minusb, minv, logb, slope_inv, minus_offset],
                    ),
                };
                op(kind::LOG, flags, scalar, body.into_iter().map(v3).collect())
            }
            Op::Cdl {
                slope,
                offset,
                power,
                saturation,
                reverse,
                clamp,
            } => op(
                kind::CDL,
                (*reverse as u8 + 2 * *clamp as u8) as f32,
                *saturation,
                vec![v3(*slope), v3(*offset), v3(*power)],
            ),
            Op::Range(r) => {
                let (flags, n) = match *r {
                    Range::ScaleMinMax {
                        scale,
                        offset,
                        lower,
                        upper,
                    } => (0.0, [scale, offset, lower, upper]),
                    Range::MinMax { lower, upper } => (1.0, [0.0, 0.0, lower, upper]),
                    Range::Min { lower } => (2.0, [0.0, 0.0, lower, 0.0]),
                    Range::Max { upper } => (3.0, [0.0, 0.0, 0.0, upper]),
                    Range::Scale { scale, offset } => (4.0, [scale, offset, 0.0, 0.0]),
                };
                op(kind::RANGE, flags, 0.0, vec![n])
            }
            Op::Lut1d(l) => op(kind::LUT1D, 0.0, 0.0, rows(&l.luts)),
            Op::Lut1dInverse(l) => op(kind::LUT1D_INVERSE, 0.0, 0.0, rows(&l.luts)),
            Op::Lut3d { lut, tetrahedral } => op(
                kind::LUT3D,
                *tetrahedral as u8 as f32,
                lut.dim as f32,
                lut.values
                    .as_chunks::<3>()
                    .0
                    .iter()
                    .map(|v| [v[0], v[1], v[2], 0.0])
                    .collect(),
            ),
            // flags: the curve's number, doubled, plus 1 for its inverse; its ends, then its constants four to a texel
            Op::Curve {
                curve,
                inverse,
                ends,
            } => op(
                kind::CURVE,
                (curve.id() * 2 + *inverse as u32) as f32,
                0.0,
                std::iter::once([ends[0], ends[1], 0.0, 0.0])
                    .chain(
                        curve
                            .constants()
                            .chunks(4)
                            .map(|c| std::array::from_fn(|i| c.get(i).copied().unwrap_or(0.0))),
                    )
                    .collect(),
            ),
            Op::GamutComp13(g) => op(
                kind::GAMUT_COMP_13,
                g.inverse as u8 as f32,
                g.power,
                vec![
                    v3(g.threshold),
                    v3(g.scale),
                    v3(g.limit_offset),
                    v3(g.limit_tail),
                ],
            ),
            Op::Surround(s) => op(
                kind::SURROUND,
                0.0,
                s.exponent,
                vec![[s.min_luminance, 0.0, 0.0, 0.0]],
            ),
            Op::Aces2Output(o) => op(kind::ACES2_OUTPUT, o.inverse as u8 as f32, 0.0, o.encode()),
        }
    }
}

/// A 1D table's channels as one texel an entry.
fn rows(luts: &[Vec<f32>; 3]) -> Vec<[f32; 4]> {
    (0..luts[0].len())
        .map(|i| [luts[0][i], luts[1][i], luts[2][i], 0.0])
        .collect()
}

/// Errors from building an op carry no place; the caller says which space and transform.
pub(crate) fn unsupported(kind: &str, why: &str) -> Error {
    Error::new(ErrorCode::Unsupported, format!("{kind} {why}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_matrix_and_its_inverse_undo_each_other() {
        let m = [
            [0.6131, 0.3395, 0.0474],
            [0.0702, 0.9164, 0.0134],
            [0.0206, 0.1096, 0.8698],
        ];
        let off = [0.01, -0.02, 0.03];
        let (f, i) = (Op::matrix(m, off), Op::matrix_inverse(m, off).unwrap());
        let mut p = [0.3, 1.7, -0.2];
        f.apply(&mut p);
        i.apply(&mut p);
        for (a, b) in p.iter().zip([0.3, 1.7, -0.2]) {
            assert!((a - b).abs() < 1e-6, "{p:?}");
        }
    }

    #[test]
    fn srgbs_curve_round_trips_and_keeps_its_linear_toe() {
        let (dec, enc) = (
            Op::moncurve([2.4; 3], [0.055; 3], false, false),
            Op::moncurve([2.4; 3], [0.055; 3], false, true),
        );
        let mut p = [0.5, 0.02, 1.0];
        dec.apply(&mut p);
        assert!((p[0] - 0.21404).abs() < 1e-5, "{p:?}");
        assert!((p[1] - 0.02 / 12.92).abs() < 1e-6, "{p:?}");
        enc.apply(&mut p);
        assert!(
            (p[0] - 0.5).abs() < 1e-5 && (p[1] - 0.02).abs() < 1e-6 && (p[2] - 1.0).abs() < 1e-5,
            "{p:?}"
        );
    }

    #[test]
    fn a_1d_table_reads_back_through_its_inverse() {
        let rows: Vec<f32> = (0..17)
            .flat_map(|i| [(i as f32 / 16.0).powf(0.5); 3])
            .collect();
        let (f, i) = (Lut1d::new(&rows), Lut1d::new(&rows).inverted().unwrap());
        let mut p = [0.3, 0.75, 0.01];
        let start = p;
        Op::Lut1d(f).apply(&mut p);
        Op::Lut1dInverse(i).apply(&mut p);
        for (a, b) in p.iter().zip(start) {
            assert!((a - b).abs() < 1e-6, "{p:?}");
        }
        let flat: Vec<f32> = (0..4).flat_map(|i| [(i.min(2)) as f32; 3]).collect();
        assert!(Lut1d::new(&flat).inverted().is_none());
    }
}
