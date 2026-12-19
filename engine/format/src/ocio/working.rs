//! A project's working space in a colour configuration (docs/decisions/colour.md#working-space-ocio): the space
//! a project's conversions (media input, CSTs, views and delivery) go through, tied to the engine's own working
//! space (linear light on BT.709 primaries, D65, unbounded) by a 3×3 matrix.
//!
//! The config says where its scene reference sits through its `aces_interchange` role (ACES2065-1), as OpenColorIO
//! 2 asks every config to; MOGA ties ACES2065-1 to its own space with OpenColorIO's built-in Bradford matrix
//! (`UTILITY - ACES-AP0_to_CIE-XYZ-D65_BFD`) and BT.709's primaries. A working space must be linear light: the engine
//! blends, blurs, fades and premultiplies in linear light, and a space only a matrix away keeps every one of those
//! the same, so MOGA checks the config's own conversion for it instead of trusting its `encoding` tag.

use super::{Config, Error, ErrorCode, Space};
use crate::ocio::config::Reference;

pub type Mat3 = [[f64; 3]; 3];

/// OpenColorIO's `UTILITY - ACES-AP0_to_CIE-XYZ-D65_BFD`, rows (as its MatrixTransform reads).
const AP0_TO_XYZ_D65: Mat3 = [
    [
        0.938_279_849_277_255_4,
        -0.004_451_445_812_361_399,
        0.016_627_523_586_776_168,
    ],
    [
        0.337_368_890_787_836_7,
        0.729_521_566_690_265_4,
        -0.066_890_457_478_102_34,
    ],
    [
        0.001_173_950_849_685_879,
        -0.003_710_706_402_052_562_5,
        1.091_594_506_312_246_5,
    ],
];

/// The engine's working space to CIE XYZ: BT.709's primaries and D65 as `engine/src/colour.rs` Primaries::to_xyz
/// builds them, so the two agree to the last digit.
fn bt709_to_xyz() -> Mat3 {
    let col = |[x, y]: [f64; 2]| [x / y, 1.0, (1.0 - x - y) / y];
    let [r, g, b] = [[0.640, 0.330], [0.300, 0.600], [0.150, 0.060]].map(col);
    let m = [[r[0], g[0], b[0]], [r[1], g[1], b[1]], [r[2], g[2], b[2]]];
    let s = mul_vec(&inverse(&m), col([0.3127, 0.3290]));
    std::array::from_fn(|i| std::array::from_fn(|j| m[i][j] * s[j]))
}

/// The engine's working space to ACES2065-1.
pub fn engine_to_aces() -> Mat3 {
    mul(&inverse(&AP0_TO_XYZ_D65), &bt709_to_xyz())
}

pub fn mul(a: &Mat3, b: &Mat3) -> Mat3 {
    std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| a[i][k] * b[k][j]).sum()))
}

pub fn mul_vec(m: &Mat3, v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}

fn det(m: &Mat3) -> f64 {
    m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1])
        - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
}

pub fn inverse(m: &Mat3) -> Mat3 {
    let d = det(m);
    let c = |i: usize, j: usize| {
        let (a, b) = ((i + 1) % 3, (i + 2) % 3);
        let (x, y) = ((j + 1) % 3, (j + 2) % 3);
        m[a][x] * m[b][y] - m[a][y] * m[b][x]
    };
    // the inverse is the adjugate (the cofactors, transposed) over the determinant
    std::array::from_fn(|i| std::array::from_fn(|j| c(j, i) / d))
}

/// A working space MOGA can use, and how its linear RGB relates to the engine's.
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Working {
    /// the space's own name (a role or an alias resolves to it)
    pub name: String,
    /// engine RGB to this space's RGB, rows
    pub from_engine: Mat3,
    /// this space's RGB to the engine's, rows
    pub to_engine: Mat3,
    /// the space that anchors the config's scene reference (its `aces_interchange` role)
    pub anchor: String,
}

/// Colours the linearity check sends through the config's conversion: dark, mid, over white and negative, so a curve
/// anywhere along the line shows (a Log or gamma curve is far from straight over any of these).
const PROBES: [[f64; 3]; 8] = [
    [0.18, 0.18, 0.18],
    [0.002, 0.01, 0.05],
    [0.9, 0.4, 0.1],
    [4.0, 2.5, 8.0],
    [16.0, 0.5, 0.02],
    [-0.05, 0.3, 0.6],
    [0.4, -0.2, 1.3],
    [-0.5, -0.5, 2.0],
];

/// How far a probe may land from the matrix's answer, relative to its size: about a hundred float32 steps, far
/// below any curve (sRGB's differs by 0.08 at 0.18) and above a matrix chain's rounding.
const LINEAR_TOLERANCE: f64 = 2e-5;

/// The 3×3 matrix a conversion is, when it is one: its result on the axes, checked on [`PROBES`] within
/// [`LINEAR_TOLERANCE`] and with nothing added at black. None for a curve, a LUT or an offset.
pub(crate) fn matrix(p: &super::Processor) -> Option<Mat3> {
    let at = |v: [f64; 3]| p.apply_rgb(v.map(|c| c as f32)).map(f64::from);
    let cols = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]].map(at);
    let origin = at([0.0; 3]);
    let m: Mat3 = std::array::from_fn(|i| std::array::from_fn(|j| cols[j][i] - origin[i]));
    let straight = origin.iter().all(|o| o.abs() <= LINEAR_TOLERANCE)
        && PROBES.iter().all(|&v| {
            let (got, want) = (at(v), mul_vec(&m, v));
            let size = v.iter().fold(1.0_f64, |a, c| a.max(c.abs()));
            got.iter()
                .zip(want)
                .all(|(g, w)| (g - w).abs() <= LINEAR_TOLERANCE * size)
        });
    straight.then_some(m)
}

impl Config {
    /// The space that anchors the config's scene reference: its `aces_interchange` role.
    fn anchor(&self) -> Result<&Space, Error> {
        let role = self
            .parsed
            .roles
            .iter()
            .find(|(r, _)| r.eq_ignore_ascii_case("aces_interchange"));
        let Some((_, target)) = role else {
            return Err(Error::new(
                ErrorCode::NoAnchor,
                "the config has no aces_interchange role, so MOGA cannot tell how its colours relate to the engine's: \
                 add `aces_interchange: <its ACES2065-1 space>` under roles"
                    .into(),
            ));
        };
        let s = self.space(target)?;
        if s.reference != Reference::Scene || s.is_data {
            return Err(Error::new(
                ErrorCode::NoAnchor,
                format!("the aces_interchange role names {:?}, which is not a scene-referred colour space", s.name),
            )
            .in_space(&s.name));
        }
        Ok(s)
    }

    /// The named space as a working space, or why it cannot be one.
    pub fn working(&self, name: &str) -> Result<Working, Error> {
        let s = self.space(name)?;
        let not = |why: &str| Err(Error::new(ErrorCode::NotWorking, why.into()).in_space(&s.name));
        if s.is_data {
            return not("a data space holds no colour, so it cannot be a working space");
        }
        if s.reference != Reference::Scene {
            return not(
                "a display-referred space cannot be a working space: choose a scene-linear one",
            );
        }
        let anchor = self.anchor()?;
        let p = self
            .processor(&anchor.name, &s.name)
            .map_err(|e| e.in_space(&s.name))?;
        let Some(m) = matrix(&p) else {
            return not(
                "it is not linear light (its conversion is not a matrix from the scene reference): the engine \
                 blends in linear light, so choose a scene-linear space such as ACEScg",
            );
        };
        if det(&m).abs() < 1e-9 {
            return not("its matrix from the scene reference cannot be inverted");
        }
        let from_engine = mul(&m, &engine_to_aces());
        Ok(Working {
            name: s.name.clone(),
            to_engine: inverse(&from_engine),
            from_engine,
            anchor: anchor.name.clone(),
        })
    }

    /// Every space a person may pick as the working space, each with why not when it cannot be one.
    pub fn working_choices(&self) -> Vec<(String, Result<Working, Error>)> {
        self.parsed
            .spaces
            .iter()
            .map(|s| (s.name.clone(), self.working(&s.name)))
            .collect()
    }
}
