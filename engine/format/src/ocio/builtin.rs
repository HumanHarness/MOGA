//! OpenColorIO's built-in transforms (`!<BuiltinTransform> {style: …}`) as the transforms they are made of, built as
//! OpenColorIO builds them (`BuiltinTransformRegistry`, `ACES.cpp`, `Displays.cpp`, the camera files): the same
//! matrices from the same primaries and adaptations in double precision, the same ranges, logarithms and gammas, and
//! the curves and fixed functions of [`super::fixed`]. MOGA has the styles the Academy's ACES configs (the CG and
//! studio configs for ACES 2.0 and 2.1) use, the ACES 2.0 output transforms among them ([`super::aces2`]); any
//! other style is reported unusable, with its name.
//!
//! The matrices' arithmetic (`ColorMatrixHelpers.cpp`) follows OpenColorIO's and the `ocio` crate's port of it:
//! Copyright Contributors to the OpenColorIO Project, and Copyright (c) 2026 Philippe Llerena, under the
//! BSD-3-Clause licence (<https://github.com/AcademySoftwareFoundation/OpenColorIO/blob/main/LICENSE>), credited in
//! the Studio's licences (scripts/studio-licenses.ts).

use super::config::{Fixed, Transform};
use super::fixed::Curve;

/// Chromaticities of red, green, blue and white.
#[derive(Clone, Copy, Debug)]
struct Primaries([[f64; 2]; 4]);

const ACES_AP0: Primaries = Primaries([
    [0.7347, 0.2653],
    [0.0, 1.0],
    [0.0001, -0.077],
    [0.32168, 0.33767],
]);
const ACES_AP1: Primaries = Primaries([
    [0.713, 0.293],
    [0.165, 0.83],
    [0.128, 0.044],
    [0.32168, 0.33767],
]);
const REC709: Primaries = Primaries([[0.64, 0.33], [0.3, 0.6], [0.15, 0.06], [0.3127, 0.329]]);
const REC2020: Primaries = Primaries([
    [0.708, 0.292],
    [0.17, 0.797],
    [0.131, 0.046],
    [0.3127, 0.329],
]);
const P3_D65: Primaries = Primaries([[0.68, 0.32], [0.265, 0.69], [0.15, 0.06], [0.3127, 0.329]]);
const REC709_D60: Primaries =
    Primaries([[0.64, 0.33], [0.3, 0.6], [0.15, 0.06], [0.32168, 0.33767]]);
const REC2020_D60: Primaries = Primaries([
    [0.708, 0.292],
    [0.17, 0.797],
    [0.131, 0.046],
    [0.32168, 0.33767],
]);
const P3_D60: Primaries = Primaries([
    [0.68, 0.32],
    [0.265, 0.69],
    [0.15, 0.06],
    [0.32168, 0.33767],
]);
const CIE_XYZ_E: Primaries =
    Primaries([[1.0, 0.0], [0.0, 1.0], [0.0, 0.0], [1.0 / 3.0, 1.0 / 3.0]]);
const CANON_CINEMA_GAMUT: Primaries =
    Primaries([[0.74, 0.27], [0.17, 1.14], [0.08, -0.1], [0.3127, 0.329]]);
const APPLE_WIDE_GAMUT: Primaries = Primaries([
    [0.725, 0.301],
    [0.221, 0.814],
    [0.068, -0.076],
    [0.3127, 0.329],
]);
/// D65 in XYZ as OpenColorIO writes it (`WHITEPOINT::D65_XYZ`).
const D65_XYZ: [f64; 3] = [0.95045592705167, 1.0, 1.08905775075988];

#[derive(Clone, Copy, PartialEq)]
enum Adaptation {
    None,
    Bradford,
    Cat02,
}

type M3 = [[f64; 3]; 3];

fn mul(a: &M3, b: &M3) -> M3 {
    std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| a[i][k] * b[k][j]).sum()))
}

fn mul_v(a: &M3, v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| a[i][0] * v[0] + a[i][1] * v[1] + a[i][2] * v[2])
}

/// OpenColorIO's `GetM44Inverse` on a 3×3 part: Gauss–Jordan with partial pivoting.
fn inverse(m: &M3) -> M3 {
    let mut a = *m;
    let mut inv: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    for c in 0..3 {
        let pivot = (c..3)
            .max_by(|&x, &y| a[x][c].abs().total_cmp(&a[y][c].abs()))
            .unwrap_or(c);
        a.swap(c, pivot);
        inv.swap(c, pivot);
        let d = a[c][c];
        for j in 0..3 {
            a[c][j] /= d;
            inv[c][j] /= d;
        }
        for r in 0..3 {
            if r != c {
                let f = a[r][c];
                for j in 0..3 {
                    a[r][j] -= f * a[c][j];
                    inv[r][j] -= f * inv[c][j];
                }
            }
        }
    }
    inv
}

/// RGB with these primaries to XYZ, white at Y = 1 (`RGBtoXYZ` from the chromaticities).
fn rgb_to_xyz(p: &Primaries) -> M3 {
    let xyz = |[x, y]: [f64; 2]| [x, y, 1.0 - x - y];
    let (r, g, b) = (xyz(p.0[0]), xyz(p.0[1]), xyz(p.0[2]));
    let m: M3 = std::array::from_fn(|i| [r[i], g[i], b[i]]);
    let [wx, wy] = p.0[3];
    let white = [wx / wy, 1.0, (1.0 - wx - wy) / wy];
    let gain = mul_v(&inverse(&m), white);
    std::array::from_fn(|i| std::array::from_fn(|j| m[i][j] * gain[j]))
}

/// A von Kries adaptation from one white to another in the cones of `method`.
fn adapt(src: [f64; 3], dst: [f64; 3], method: Adaptation) -> M3 {
    let cones: M3 = if method == Adaptation::Cat02 {
        [
            [0.7328, 0.4296, -0.1624],
            [-0.7036, 1.6975, 0.0061],
            [0.0030, 0.0136, 0.9834],
        ]
    } else {
        [
            [0.8951, 0.2664, -0.1614],
            [-0.7502, 1.7135, 0.0367],
            [0.0389, -0.0685, 1.0296],
        ]
    };
    let (s, d) = (mul_v(&cones, src), mul_v(&cones, dst));
    let scale: M3 = [
        [d[0] / s[0], 0.0, 0.0],
        [0.0, d[1] / s[1], 0.0],
        [0.0, 0.0, d[2] / s[2]],
    ];
    mul(&inverse(&cones), &mul(&scale, &cones))
}

/// `BuildConversionMatrix`: RGB in `src` to RGB in `dst`, adapting white when the whites differ (or when a white
/// is given in XYZ for either end, as the conversions to and from XYZ D65 give one).
fn conversion(
    src: &Primaries,
    dst: &Primaries,
    src_white: Option<[f64; 3]>,
    dst_white: Option<[f64; 3]>,
    method: Adaptation,
) -> M3 {
    let src_to_xyz = rgb_to_xyz(src);
    let dst_to_xyz = rgb_to_xyz(dst);
    let xyz_to_dst = inverse(&dst_to_xyz);
    let same_white = src_white.is_none() && dst_white.is_none() && src.0[3] == dst.0[3];
    if same_white || method == Adaptation::None {
        return mul(&xyz_to_dst, &src_to_xyz);
    }
    let dst_w = dst_white.unwrap_or_else(|| mul_v(&dst_to_xyz, [1.0; 3]));
    let src_w = src_white.unwrap_or_else(|| mul_v(&src_to_xyz, [1.0; 3]));
    mul(&xyz_to_dst, &mul(&adapt(src_w, dst_w, method), &src_to_xyz))
}

fn matrix(m: M3, inverse: bool) -> Transform {
    let mut m16 = [0.0; 16];
    for i in 0..3 {
        for j in 0..3 {
            m16[i * 4 + j] = m[i][j];
        }
    }
    m16[15] = 1.0;
    Transform::Matrix {
        m: m16,
        offset: [0.0; 4],
        inverse,
    }
}

fn scale_offset(scale: f64, offset: f64) -> Transform {
    let mut t = matrix(
        [[scale, 0.0, 0.0], [0.0, scale, 0.0], [0.0, 0.0, scale]],
        false,
    );
    if let Transform::Matrix { offset: o, .. } = &mut t {
        *o = [offset, offset, offset, 0.0];
    }
    t
}

fn to_xyz_d65(p: &Primaries, method: Adaptation) -> M3 {
    conversion(p, &CIE_XYZ_E, None, Some(D65_XYZ), method)
}

fn from_xyz_d65(p: &Primaries) -> M3 {
    conversion(&CIE_XYZ_E, p, Some(D65_XYZ), None, Adaptation::None)
}

fn curve(c: Curve) -> Transform {
    Transform::Fixed {
        function: Fixed::Curve(c),
        inverse: false,
    }
}

fn range(min: Option<(f64, f64)>, max: Option<(f64, f64)>) -> Transform {
    Transform::Range {
        min,
        max,
        clamp: true,
        inverse: false,
    }
}

/// The ACEScct curve, log to linear (`LogCameraTransform` inverted).
fn acescct_to_linear() -> Transform {
    Transform::LogCamera {
        base: 2.0,
        log_slope: [1.0 / 17.52; 3],
        log_offset: [9.72 / 17.52; 3],
        lin_slope: [1.0; 3],
        lin_offset: [0.0; 3],
        lin_break: [0.0078125; 3],
        linear_slope: None,
        inverse: true,
    }
}

/// XYZ D65 to a display's primaries and a power (inverted `ExponentTransform`) or sRGB-shaped curve.
fn display(p: &Primaries, gamma: f64, offset: Option<f64>, mirror: bool) -> Vec<Transform> {
    let curve = match offset {
        None => Transform::Exponent {
            value: [gamma, gamma, gamma, 1.0],
            negative: if mirror { "mirror" } else { "clamp" }.into(),
            inverse: true,
        },
        Some(offset) => Transform::ExponentWithLinear {
            gamma: [gamma, gamma, gamma, 1.0],
            offset: [offset, offset, offset, 0.0],
            negative: if mirror { "mirror" } else { "linear" }.into(),
            inverse: true,
        },
    };
    vec![matrix(from_xyz_d65(p), false), curve]
}

/// ADX's density to ACES2065-1, after the code's scale and offset.
fn adx(scale: f64, offset: f64) -> Vec<Transform> {
    // CTL stores these transposed
    let cdd_to_cid = [
        [0.75573, 0.22197, 0.02230],
        [0.05901, 0.96928, -0.02829],
        [0.16134, 0.07406, 0.76460],
    ];
    let exp_to_aces = [
        [0.72286, 0.12630, 0.15084],
        [0.11923, 0.76418, 0.11659],
        [0.01427, 0.08213, 0.90359],
    ];
    vec![
        scale_offset(scale, offset),
        matrix(cdd_to_cid, false),
        curve(Curve::AdxDensity),
        Transform::Log {
            base: 10.0,
            inverse: true,
        },
        matrix(exp_to_aces, false),
    ]
}

/// An ACES 2.0 output transform (`ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - …_2.0`), as OpenColorIO's
/// `ACES2OutputTransform` builds it: clamp to AP1's 0 to its upper bound, the display rendering for a peak and a
/// limiting gamut, clamp to the peak, optionally scale so the limiting white fits the encoding gamut (a D60 white
/// simulated in D65), a linear scale (cinema's 48 nits as 100), then to XYZ from the limiting primaries.
fn aces2_output(
    peak: f32,
    limiting: &Primaries,
    encoding: &Primaries,
    linear_scale: f32,
    scale_white: bool,
) -> Vec<Transform> {
    let to_ap1 = conversion(&ACES_AP0, &ACES_AP1, None, None, Adaptation::None);
    // in single precision, as OpenColorIO computes it
    let upper =
        8.0f32 * (128.0f32 + 768.0f32 * ((peak / 100.0f32).ln() / (10000.0f32 / 100.0f32).ln()));
    let p = limiting.0;
    let mut out = vec![
        matrix(to_ap1, false),
        range(Some((0.0, 0.0)), Some((upper as f64, upper as f64))),
        matrix(to_ap1, true),
        Transform::Fixed {
            function: Fixed::Aces2Output([
                peak as f64,
                p[0][0],
                p[0][1],
                p[1][0],
                p[1][1],
                p[2][0],
                p[2][1],
                p[3][0],
                p[3][1],
            ]),
            inverse: false,
        },
    ];
    let norm_peak = (peak / 100.0f32) as f64;
    out.push(range(Some((0.0, 0.0)), Some((norm_peak, norm_peak))));
    if scale_white {
        let white = mul_v(
            &conversion(limiting, encoding, None, None, Adaptation::None),
            [1.0; 3],
        );
        out.push(scale_offset(
            1.0 / white[0].max(white[1]).max(white[2]),
            0.0,
        ));
    }
    if linear_scale != 1.0 {
        out.push(scale_offset(linear_scale as f64, 0.0));
    }
    out.push(matrix(
        conversion(limiting, &CIE_XYZ_E, None, Some(D65_XYZ), Adaptation::None),
        false,
    ));
    out
}

/// The ACES 2.0 output transforms: style (after `ACES-OUTPUT - ACES2065-1_TO_CIE-XYZ-D65 - `), peak luminance,
/// limiting and encoding primaries, linear scale, white scaled.
const ACES2_OUTPUTS: [(&str, f32, Primaries, Primaries, f32, bool); 31] = [
    ("SDR-100NIT-REC709_2.0", 100.0, REC709, REC709, 1.0, false),
    ("SDR-100NIT-P3-D65_2.0", 100.0, P3_D65, P3_D65, 1.0, false),
    // 108 and 300 nits of cinema: 108 · 100 / 48 and 300 · 100 / 48 with 48 nits as 100
    ("HDR-108NIT-P3-D65_2.0", 225.0, P3_D65, P3_D65, 0.48, false),
    ("HDR-300NIT-P3-D65_2.0", 625.0, P3_D65, P3_D65, 0.48, false),
    ("HDR-500NIT-P3-D65_2.0", 500.0, P3_D65, P3_D65, 1.0, false),
    ("HDR-1000NIT-P3-D65_2.0", 1000.0, P3_D65, P3_D65, 1.0, false),
    ("HDR-2000NIT-P3-D65_2.0", 2000.0, P3_D65, P3_D65, 1.0, false),
    ("HDR-4000NIT-P3-D65_2.0", 4000.0, P3_D65, P3_D65, 1.0, false),
    (
        "HDR-500NIT-REC2020_2.0",
        500.0,
        REC2020,
        REC2020,
        1.0,
        false,
    ),
    (
        "HDR-1000NIT-REC2020_2.0",
        1000.0,
        REC2020,
        REC2020,
        1.0,
        false,
    ),
    (
        "HDR-2000NIT-REC2020_2.0",
        2000.0,
        REC2020,
        REC2020,
        1.0,
        false,
    ),
    (
        "HDR-4000NIT-REC2020_2.0",
        4000.0,
        REC2020,
        REC2020,
        1.0,
        false,
    ),
    (
        "SDR-100NIT-REC709-D60-IN-REC709-D65_2.0",
        100.0,
        REC709_D60,
        REC709,
        1.0,
        true,
    ),
    (
        "SDR-100NIT-REC709-D60-IN-P3-D65_2.0",
        100.0,
        REC709_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "SDR-100NIT-REC709-D60-IN-REC2020-D65_2.0",
        100.0,
        REC709_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "SDR-100NIT-P3-D60-IN-P3-D65_2.0",
        100.0,
        P3_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "SDR-100NIT-P3-D60-IN-XYZ-E_2.0",
        100.0,
        P3_D60,
        CIE_XYZ_E,
        1.0,
        false,
    ),
    (
        "HDR-108NIT-P3-D60-IN-P3-D65_2.0",
        225.0,
        P3_D60,
        P3_D65,
        0.48,
        true,
    ),
    (
        "HDR-300NIT-P3-D60-IN-XYZ-E_2.0",
        625.0,
        P3_D60,
        CIE_XYZ_E,
        0.48,
        true,
    ),
    (
        "HDR-500NIT-P3-D60-IN-P3-D65_2.0",
        500.0,
        P3_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "HDR-1000NIT-P3-D60-IN-P3-D65_2.0",
        1000.0,
        P3_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "HDR-2000NIT-P3-D60-IN-P3-D65_2.0",
        2000.0,
        P3_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "HDR-4000NIT-P3-D60-IN-P3-D65_2.0",
        4000.0,
        P3_D60,
        P3_D65,
        1.0,
        true,
    ),
    (
        "HDR-500NIT-P3-D60-IN-REC2020-D65_2.0",
        500.0,
        P3_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-1000NIT-P3-D60-IN-REC2020-D65_2.0",
        1000.0,
        P3_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-2000NIT-P3-D60-IN-REC2020-D65_2.0",
        2000.0,
        P3_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-4000NIT-P3-D60-IN-REC2020-D65_2.0",
        4000.0,
        P3_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-500NIT-REC2020-D60-IN-REC2020-D65_2.0",
        500.0,
        REC2020_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-1000NIT-REC2020-D60-IN-REC2020-D65_2.0",
        1000.0,
        REC2020_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-2000NIT-REC2020-D60-IN-REC2020-D65_2.0",
        2000.0,
        REC2020_D60,
        REC2020,
        1.0,
        true,
    ),
    (
        "HDR-4000NIT-REC2020-D60-IN-REC2020-D65_2.0",
        4000.0,
        REC2020_D60,
        REC2020,
        1.0,
        true,
    ),
];

/// The transforms a built-in style is made of, forward; `None` for a style MOGA does not have.
pub(crate) fn transforms(style: &str) -> Option<Vec<Transform>> {
    use Adaptation::{Bradford, Cat02};
    let ap1_to_ap0 = || conversion(&ACES_AP1, &ACES_AP0, None, None, Adaptation::None);
    // OpenColorIO matches styles without regard to case
    let style = style.to_ascii_uppercase();
    if let Some(rest) = style.strip_prefix("ACES-OUTPUT - ACES2065-1_TO_CIE-XYZ-D65 - ") {
        let (_, peak, lim, enc, scale, white) = ACES2_OUTPUTS.iter().find(|o| o.0 == rest)?;
        return Some(aces2_output(*peak, lim, enc, *scale, *white));
    }
    Some(match style.as_str() {
        "UTILITY - ACES-AP0_TO_CIE-XYZ-D65_BFD" => {
            vec![matrix(to_xyz_d65(&ACES_AP0, Bradford), false)]
        }
        "UTILITY - ACES-AP1_TO_CIE-XYZ-D65_BFD" => {
            vec![matrix(to_xyz_d65(&ACES_AP1, Bradford), false)]
        }
        "UTILITY - ACES-AP1_TO_LINEAR-REC709_BFD" => vec![matrix(
            conversion(&ACES_AP1, &REC709, None, None, Bradford),
            false,
        )],
        "CURVE - ACESCCT-LOG_TO_LINEAR" => vec![acescct_to_linear()],
        "ACESCCT_TO_ACES2065-1" => vec![acescct_to_linear(), matrix(ap1_to_ap0(), false)],
        "ACESCC_TO_ACES2065-1" => vec![
            range(Some((-0.36, 0.0)), Some((1.5, 1.0))),
            curve(Curve::AcesCc),
            matrix(ap1_to_ap0(), false),
            // what the CTL does to ACES2065-1 when the transform is inverted: nothing below 0
            range(Some((0.0, 0.0)), None),
        ],
        "ACESCG_TO_ACES2065-1" => vec![matrix(ap1_to_ap0(), false)],
        "ADX10_TO_ACES2065-1" => adx(1023.0 / 500.0, -95.0 / 500.0),
        "ADX16_TO_ACES2065-1" => adx(65535.0 / 8000.0, -1520.0 / 8000.0),
        "ACES-LMT - ACES 1.3 REFERENCE GAMUT COMPRESSION" => {
            let m = conversion(&ACES_AP0, &ACES_AP1, None, None, Adaptation::None);
            vec![
                matrix(m, false),
                Transform::Fixed {
                    function: Fixed::GamutComp13([1.147, 1.264, 1.312, 0.815, 0.803, 0.880, 1.2]),
                    inverse: false,
                },
                matrix(m, true),
            ]
        }
        "CANON_CLOG2-CGAMUT_TO_ACES2065-1" => vec![
            curve(Curve::CanonLog2),
            matrix(
                conversion(&CANON_CINEMA_GAMUT, &ACES_AP0, None, None, Cat02),
                false,
            ),
        ],
        "CURVE - CANON_CLOG2_TO_LINEAR" => vec![curve(Curve::CanonLog2)],
        "CANON_CLOG3-CGAMUT_TO_ACES2065-1" => vec![
            curve(Curve::CanonLog3),
            matrix(
                conversion(&CANON_CINEMA_GAMUT, &ACES_AP0, None, None, Cat02),
                false,
            ),
        ],
        "CURVE - CANON_CLOG3_TO_LINEAR" => vec![curve(Curve::CanonLog3)],
        "APPLE_LOG_TO_ACES2065-1" => vec![
            curve(Curve::AppleLog),
            matrix(conversion(&REC2020, &ACES_AP0, None, None, Bradford), false),
        ],
        "APPLE_LOG-APPLEWG_TO_ACES2065-1" => vec![
            curve(Curve::AppleLog),
            matrix(
                conversion(&APPLE_WIDE_GAMUT, &ACES_AP0, None, None, Bradford),
                false,
            ),
        ],
        "CURVE - APPLE_LOG_TO_LINEAR" => vec![curve(Curve::AppleLog)],
        "DISPLAY - CIE-XYZ-D65_TO_REC.1886-REC.709" => display(&REC709, 2.4, None, false),
        "DISPLAY - CIE-XYZ-D65_TO_REC.1886-REC.709 - MIRROR NEGS" => {
            display(&REC709, 2.4, None, true)
        }
        "DISPLAY - CIE-XYZ-D65_TO_REC.1886-REC.2020" => display(&REC2020, 2.4, None, false),
        "DISPLAY - CIE-XYZ-D65_TO_REC.1886-REC.2020 - MIRROR NEGS" => {
            display(&REC2020, 2.4, None, true)
        }
        "DISPLAY - CIE-XYZ-D65_TO_G2.2-REC.709" => display(&REC709, 2.2, None, false),
        "DISPLAY - CIE-XYZ-D65_TO_G2.2-REC.709 - MIRROR NEGS" => display(&REC709, 2.2, None, true),
        "DISPLAY - CIE-XYZ-D65_TO_SRGB" => display(&REC709, 2.4, Some(0.055), false),
        "DISPLAY - CIE-XYZ-D65_TO_SRGB - MIRROR NEGS" => display(&REC709, 2.4, Some(0.055), true),
        "DISPLAY - CIE-XYZ-D65_TO_G2.6-P3-D65" => display(&P3_D65, 2.6, None, false),
        "DISPLAY - CIE-XYZ-D65_TO_G2.6-P3-D65 - MIRROR NEGS" => display(&P3_D65, 2.6, None, true),
        "DISPLAY - CIE-XYZ-D65_TO_DISPLAYP3" | "DISPLAY - CIE-XYZ-D65_TO_DISPLAYP3-HDR" => {
            display(&P3_D65, 2.4, Some(0.055), true)
        }
        "CURVE - ST-2084_TO_LINEAR" => vec![curve(Curve::PqDecode)],
        "CURVE - LINEAR_TO_ST-2084" => vec![curve(Curve::Pq)],
        "DISPLAY - CIE-XYZ-D65_TO_REC.2100-PQ" => {
            vec![matrix(from_xyz_d65(&REC2020), false), curve(Curve::Pq)]
        }
        "DISPLAY - CIE-XYZ-D65_TO_ST2084-P3-D65" => {
            vec![matrix(from_xyz_d65(&P3_D65), false), curve(Curve::Pq)]
        }
        "CURVE - HLG-OETF-INVERSE" => vec![curve(Curve::HlgDecode)],
        "CURVE - HLG-OETF" => vec![curve(Curve::Hlg)],
        "DISPLAY - CIE-XYZ-D65_TO_REC.2100-HLG-1000NIT" => {
            // BT.2100's system gamma for a 1000-nit display, and its signal's 3-for-1 scale
            let (peak, e_max) = (1000.0f64, 3.0f64);
            let gamma = 1.2 + 0.42 * (peak / 1000.0).log10();
            vec![
                matrix(from_xyz_d65(&REC2020), false),
                scale_offset(100.0, 0.0),
                scale_offset(e_max.powf(gamma) / peak, 0.0),
                Transform::Fixed {
                    function: Fixed::Surround(1.0 / gamma),
                    inverse: false,
                },
                curve(Curve::Hlg),
            ]
        }
        _ => return None,
    })
}
