//! The LUT files a colour configuration may name (docs/decisions/colour.md#ocio): `.cube` (the Iridas form with
//! `DOMAIN_MIN`/`DOMAIN_MAX`, and the Resolve form with `LUT_1D_INPUT_RANGE`/`LUT_3D_INPUT_RANGE` and a 1D shaper
//! before a 3D table) and Sony's `.spi1d`. Each is read as OpenColorIO's readers read it: a domain other than 0–1
//! becomes a scale and offset before the table, and a 3D table is stored blue-fastest, as OpenColorIO indexes it.

use super::ops::{Lut1d, Lut3d, Op};
use super::{Error, ErrorCode};

/// The largest table OpenColorIO reads (`MAX_1D_LUT_LENGTH`, `MAX_3D_LUT_LENGTH`).
const MAX_1D: usize = 1 << 24;
const MAX_3D: usize = 129;

/// What a LUT file holds, in the order it is applied going forward.
#[derive(Clone, Debug)]
pub(crate) enum Step {
    /// `(x - min) / (max - min)` per channel: the file's domain mapped to the table's 0–1.
    Domain {
        min: [f64; 3],
        max: [f64; 3],
    },
    Lut1d(Lut1d),
    Lut3d(Lut3d),
}

/// A LUT file read whole. `path` is where it is in the bundle, for the errors.
pub(crate) fn read(path: &str, bytes: &[u8]) -> Result<Vec<Step>, Error> {
    let lower = path.to_ascii_lowercase();
    let text = std::str::from_utf8(bytes).map_err(|_| bad(path, "it is not text".into()))?;
    if lower.ends_with(".cube") {
        cube(path, text)
    } else if lower.ends_with(".spi1d") {
        spi1d(path, text)
    } else {
        let ext = lower.rsplit_once('.').map(|(_, e)| e).unwrap_or("");
        Err(Error::new(
            ErrorCode::Unsupported,
            format!(
                "{path}: MOGA reads .cube and .spi1d LUTs, not .{ext}: convert it to .cube (ociobakelut can) or use a \
                 config without it"
            ),
        )
        .at_path(path))
    }
}

fn bad(path: &str, why: String) -> Error {
    Error::new(
        ErrorCode::Lut,
        format!("{path} is not a LUT MOGA can read: {why}"),
    )
    .at_path(path)
}

fn floats<'a>(
    path: &str,
    line: usize,
    words: impl Iterator<Item = &'a str>,
) -> Result<Vec<f32>, Error> {
    words
        .map(|w| {
            w.parse::<f32>()
                .map_err(|_| bad(path, format!("line {line}: {w:?} is not a number")))
        })
        .collect()
}

fn cube(path: &str, text: &str) -> Result<Vec<Step>, Error> {
    let (mut size1, mut size3) = (0usize, 0usize);
    let (mut dmin, mut dmax) = ([0.0f64; 3], [1.0f64; 3]);
    let (mut range1, mut range3): (Option<[f64; 2]>, Option<[f64; 2]>) = (None, None);
    let mut values: Vec<f32> = Vec::new();
    for (i, raw) in text.lines().enumerate() {
        let n = i + 1;
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut words = line.split_whitespace();
        let key = words.next().unwrap_or_default();
        let upper = key.to_ascii_uppercase();
        let int = |words: &mut std::str::SplitWhitespace| -> Result<usize, Error> {
            words
                .next()
                .and_then(|w| w.parse::<usize>().ok())
                .ok_or_else(|| bad(path, format!("line {n}: {key} needs a size")))
        };
        match upper.as_str() {
            "TITLE" => {}
            "LUT_1D_SIZE" => {
                size1 = int(&mut words)?;
                if !(2..=MAX_1D).contains(&size1) {
                    return Err(bad(
                        path,
                        format!("LUT_1D_SIZE must be between 2 and {MAX_1D}"),
                    ));
                }
            }
            "LUT_3D_SIZE" => {
                size3 = int(&mut words)?;
                if !(2..=MAX_3D).contains(&size3) {
                    return Err(bad(
                        path,
                        format!("LUT_3D_SIZE must be between 2 and {MAX_3D}"),
                    ));
                }
            }
            "LUT_2D_SIZE" => return Err(bad(path, "2D tables (LUT_2D_SIZE) are not read".into())),
            "DOMAIN_MIN" | "DOMAIN_MAX" => {
                let v = floats(path, n, words)?;
                let [r, g, b] = v[..] else {
                    return Err(bad(path, format!("line {n}: {key} needs three numbers")));
                };
                let to = if upper == "DOMAIN_MIN" {
                    &mut dmin
                } else {
                    &mut dmax
                };
                *to = [r as f64, g as f64, b as f64];
            }
            "LUT_1D_INPUT_RANGE" | "LUT_3D_INPUT_RANGE" => {
                let v = floats(path, n, words)?;
                let [lo, hi] = v[..] else {
                    return Err(bad(path, format!("line {n}: {key} needs two numbers")));
                };
                let to = if upper == "LUT_1D_INPUT_RANGE" {
                    &mut range1
                } else {
                    &mut range3
                };
                *to = Some([lo as f64, hi as f64]);
            }
            _ if key
                .starts_with(|c: char| c.is_ascii_digit() || c == '-' || c == '+' || c == '.') =>
            {
                let v = floats(path, n, std::iter::once(key).chain(words))?;
                if v.len() != 3 {
                    return Err(bad(path, format!("line {n}: a table row is three numbers")));
                }
                values.extend_from_slice(&v);
            }
            _ => return Err(bad(path, format!("line {n}: unknown keyword {key}"))),
        }
    }
    if size1 == 0 && size3 == 0 {
        return Err(bad(
            path,
            "it says neither LUT_1D_SIZE nor LUT_3D_SIZE".into(),
        ));
    }
    let want = size1 * 3 + size3 * size3 * size3 * 3;
    if values.len() != want {
        return Err(bad(
            path,
            format!(
                "it has {} table rows where its sizes need {}",
                values.len() / 3,
                want / 3
            ),
        ));
    }
    let mut steps = Vec::new();
    // The Iridas form's domain applies to whichever table it holds; the Resolve form gives each table its own range.
    let domain = |range: Option<[f64; 2]>| match range {
        Some([lo, hi]) => ([lo; 3], [hi; 3]),
        None => (dmin, dmax),
    };
    let (one, three) = values.split_at(size1 * 3);
    if size1 > 0 {
        let (min, max) = domain(range1);
        push_domain(path, &mut steps, min, max)?;
        steps.push(Step::Lut1d(Lut1d::new(one)));
    }
    if size3 > 0 {
        let (min, max) = domain(range3);
        push_domain(path, &mut steps, min, max)?;
        steps.push(Step::Lut3d(Lut3d::from_red_fastest(size3, three)));
    }
    Ok(steps)
}

fn push_domain(
    path: &str,
    steps: &mut Vec<Step>,
    min: [f64; 3],
    max: [f64; 3],
) -> Result<(), Error> {
    if (0..3).any(|i| max[i] == min[i]) {
        return Err(bad(
            path,
            "its domain's minimum and maximum are equal".into(),
        ));
    }
    if min != [0.0; 3] || max != [1.0; 3] {
        steps.push(Step::Domain { min, max });
    }
    Ok(())
}

fn spi1d(path: &str, text: &str) -> Result<Vec<Step>, Error> {
    let mut lines = text.lines().enumerate();
    let (mut from, mut length, mut components) = ([0.0f64, 1.0], 0usize, 0usize);
    let mut version = false;
    for (i, raw) in lines.by_ref() {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        let mut words = line.split_whitespace();
        match words.next() {
            Some("Version") => version = words.next() == Some("1"),
            Some("From") => {
                let v = floats(path, i + 1, words)?;
                let [lo, hi] = v[..] else {
                    return Err(bad(path, format!("line {}: From needs two numbers", i + 1)));
                };
                from = [lo as f64, hi as f64];
            }
            Some("Length") => length = words.next().and_then(|w| w.parse().ok()).unwrap_or(0),
            Some("Components") => {
                components = words.next().and_then(|w| w.parse().ok()).unwrap_or(0)
            }
            Some("{") => break,
            Some(w) => return Err(bad(path, format!("line {}: unknown keyword {w}", i + 1))),
            None => {}
        }
    }
    if !version {
        return Err(bad(path, "it does not say Version 1".into()));
    }
    if !(2..=MAX_1D).contains(&length) {
        return Err(bad(path, format!("Length must be between 2 and {MAX_1D}")));
    }
    if components != 1 && components != 3 {
        return Err(bad(
            path,
            "MOGA reads spi1d tables of 1 or 3 components".into(),
        ));
    }
    let mut values = Vec::with_capacity(length * 3);
    for (i, raw) in lines {
        let line = raw.trim();
        if line.is_empty() {
            continue;
        }
        if line == "}" {
            break;
        }
        let v = floats(path, i + 1, line.split_whitespace())?;
        if v.len() != components {
            return Err(bad(
                path,
                format!("line {}: a row is {components} numbers", i + 1),
            ));
        }
        if components == 1 {
            values.extend_from_slice(&[v[0]; 3]);
        } else {
            values.extend_from_slice(&v);
        }
    }
    if values.len() != length * 3 {
        return Err(bad(
            path,
            format!(
                "it has {} rows where Length says {length}",
                values.len() / 3
            ),
        ));
    }
    let mut steps = Vec::new();
    push_domain(path, &mut steps, [from[0]; 3], [from[1]; 3])?;
    steps.push(Step::Lut1d(Lut1d::new(&values)));
    Ok(steps)
}

/// The ops a file's steps make, forward or inverted (the steps reversed, each inverted).
pub(crate) fn ops(
    path: &str,
    steps: &[Step],
    tetrahedral: bool,
    inverse: bool,
) -> Result<Vec<Op>, Error> {
    let one = |s: &Step| -> Result<Op, Error> {
        Ok(match s {
            Step::Domain { min, max } => {
                let scale: [f64; 3] = std::array::from_fn(|i| 1.0 / (max[i] - min[i]));
                let offset: [f64; 3] = std::array::from_fn(|i| -min[i] * scale[i]);
                let m = [
                    [scale[0], 0.0, 0.0],
                    [0.0, scale[1], 0.0],
                    [0.0, 0.0, scale[2]],
                ];
                if inverse {
                    Op::matrix_inverse(m, offset)?
                } else {
                    Op::matrix(m, offset)
                }
            }
            Step::Lut1d(l) => {
                if inverse {
                    Op::Lut1dInverse(l.inverted().ok_or_else(|| {
                        Error::new(
                            ErrorCode::Unsupported,
                            format!(
                                "{path} is used inverted, and MOGA inverts only 1D tables whose every channel rises \
                                 strictly: give the space a forward table for this direction"
                            ),
                        )
                        .at_path(path)
                    })?)
                } else {
                    Op::Lut1d(l.clone())
                }
            }
            Step::Lut3d(l) => {
                if inverse {
                    return Err(Error::new(
                        ErrorCode::Unsupported,
                        format!(
                            "{path} is a 3D LUT used inverted, which MOGA does not do: bake the inverse into its own \
                             .cube (ociobakelut can) and name that one"
                        ),
                    )
                    .at_path(path));
                }
                Op::Lut3d {
                    lut: l.clone(),
                    tetrahedral,
                }
            }
        })
    };
    if inverse {
        steps.iter().rev().map(one).collect()
    } else {
        steps.iter().map(one).collect()
    }
}
