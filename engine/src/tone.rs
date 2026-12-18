//! A grade's tables on display values: levels and the master curve as one per-channel table, and a gradient map that a
//! pixel's luma reads. Each is [`SAMPLES`] entries that the shader reads in the frame's segment buffer, between two
//! entries linearly, so a keyed level or stop costs a table a frame and no texture, binding or pipeline.

use crate::scene::Grade;

/// Entries in a table: steps of 1/1023, finer than an 8-bit picture, so a steep curve or a hard stop stays sharp.
pub const SAMPLES: usize = 1024;

/// Levels then the curve, the same for each channel (rgb; a): `None` when both leave every value as it is.
pub fn levels_curve(g: &Grade) -> Option<Vec<[f32; 4]>> {
    let (ib, iw) = (g.input_black.clamp(0.0, 1.0), g.input_white.clamp(0.0, 1.0));
    let gamma = g.gamma.clamp(0.1, 10.0);
    let (ob, ow) = (
        g.output_black.clamp(0.0, 1.0),
        g.output_white.clamp(0.0, 1.0),
    );
    let curve = curve_points(&g.curve);
    if ib == 0.0 && iw == 1.0 && gamma == 1.0 && ob == 0.0 && ow == 1.0 && curve.is_none() {
        return None;
    }
    let curve = curve.map(|(pts, m)| move |x: f64| hermite(&pts, &m, x));
    Some(
        (0..SAMPLES)
            .map(|i| {
                let x = i as f64 / (SAMPLES - 1) as f64;
                // a black point past the white one inverts, as After Effects' Levels does
                let v = if (iw - ib).abs() < 1e-6 {
                    if x >= ib { 1.0 } else { 0.0 }
                } else {
                    ((x - ib) / (iw - ib)).clamp(0.0, 1.0)
                };
                let v = ob + v.powf(1.0 / gamma) * (ow - ob);
                let v = curve.as_ref().map_or(v, |c| c(v)) as f32;
                [v, v, v, 1.0]
            })
            .collect(),
    )
}

/// The stops (place, straight sRGB) as a table luma 0 to 1 reads: `None` without stops.
pub fn gradient_map(stops: &[(f64, [f32; 4])]) -> Option<Vec<[f32; 4]>> {
    let mut stops: Vec<(f64, [f32; 4])> =
        stops.iter().map(|(p, c)| (p.clamp(0.0, 1.0), *c)).collect();
    // in place order, a later stop at the same place after an earlier one (a hard edge), as CSS lays them
    stops.sort_by(|a, b| a.0.total_cmp(&b.0));
    let (first, last) = (*stops.first()?, *stops.last()?);
    Some(
        (0..SAMPLES)
            .map(|i| {
                let x = i as f64 / (SAMPLES - 1) as f64;
                if x <= first.0 {
                    return first.1;
                }
                if x >= last.0 {
                    return last.1;
                }
                let j = stops.partition_point(|s| s.0 <= x);
                let (a, b) = (stops[j - 1], stops[j]);
                let u = ((x - a.0) / (b.0 - a.0).max(1e-9)) as f32;
                std::array::from_fn(|k| a.1[k] + (b.1[k] - a.1[k]) * u)
            })
            .collect(),
    )
}

/// The curve's points in order with each one's slope (Fritsch–Carlson, so it never overshoots between points, as
/// core/grade.ts curveTable): `None` for fewer than two points.
fn curve_points(points: &[[f64; 2]]) -> Option<(Vec<[f64; 2]>, Vec<f64>)> {
    let mut pts: Vec<[f64; 2]> = points
        .iter()
        .map(|[x, y]| [x.clamp(0.0, 1.0), y.clamp(0.0, 1.0)])
        .collect();
    pts.sort_by(|a, b| a[0].total_cmp(&b[0]));
    pts.dedup_by(|b, a| b[0] <= a[0]);
    let n = pts.len();
    if n < 2 {
        return None;
    }
    let d: Vec<f64> = pts
        .windows(2)
        .map(|w| (w[1][1] - w[0][1]) / (w[1][0] - w[0][0]))
        .collect();
    let mut m = vec![0.0; n];
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for i in 1..n - 1 {
        m[i] = if d[i - 1] * d[i] <= 0.0 {
            0.0
        } else {
            (d[i - 1] + d[i]) / 2.0
        };
    }
    for i in 0..n - 1 {
        if d[i] == 0.0 {
            m[i] = 0.0;
            m[i + 1] = 0.0;
            continue;
        }
        let (a, b) = (m[i] / d[i], m[i + 1] / d[i]);
        let s = a * a + b * b;
        if s > 9.0 {
            let k = 3.0 / s.sqrt();
            m[i] = k * a * d[i];
            m[i + 1] = k * b * d[i];
        }
    }
    Some((pts, m))
}

fn hermite(pts: &[[f64; 2]], m: &[f64], x: f64) -> f64 {
    let n = pts.len();
    if x <= pts[0][0] {
        return pts[0][1];
    }
    if x >= pts[n - 1][0] {
        return pts[n - 1][1];
    }
    let i = pts
        .partition_point(|p| p[0] < x)
        .saturating_sub(1)
        .min(n - 2);
    let h = pts[i + 1][0] - pts[i][0];
    let u = (x - pts[i][0]) / h;
    let (u2, u3) = (u * u, u * u * u);
    ((2.0 * u3 - 3.0 * u2 + 1.0) * pts[i][1]
        + (u3 - 2.0 * u2 + u) * h * m[i]
        + (-2.0 * u3 + 3.0 * u2) * pts[i + 1][1]
        + (u3 - u2) * h * m[i + 1])
        .clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grade() -> Grade {
        serde_json::from_str("{}").unwrap()
    }

    #[test]
    fn neutral_levels_and_no_curve_need_no_table() {
        assert!(levels_curve(&grade()).is_none());
        assert!(gradient_map(&[]).is_none());
    }

    #[test]
    fn levels_stretch_the_input_range_and_bend_its_middle() {
        let g = Grade {
            input_black: 0.2,
            input_white: 0.6,
            gamma: 2.0,
            output_black: 0.1,
            ..grade()
        };
        let t = levels_curve(&g).unwrap();
        let at = |x: f64| t[(x * (SAMPLES - 1) as f64).round() as usize][0] as f64;
        assert!((at(0.1) - 0.1).abs() < 1e-6);
        assert!((at(0.8) - 1.0).abs() < 1e-6);
        // half way through the input range (at the nearest entry): 0.5^(1/2) of the way from 0.1 to 1
        let x = (0.4f64 * 1023.0).round() / 1023.0;
        let want = 0.1 + 0.9 * ((x - 0.2) / 0.4).sqrt();
        assert!((at(x) - want).abs() < 1e-5, "{} vs {want}", at(x));
    }

    #[test]
    fn the_curve_passes_through_its_points_without_overshooting() {
        let g = Grade {
            curve: vec![[0.0, 0.0], [0.25, 0.1], [0.75, 0.9], [1.0, 1.0]],
            ..grade()
        };
        let t = levels_curve(&g).unwrap();
        assert!((t[0][0]).abs() < 1e-6 && (t[SAMPLES - 1][0] - 1.0).abs() < 1e-6);
        let quarter = t[(0.25f64 * 1023.0).round() as usize][0];
        assert!((quarter - 0.1).abs() < 2e-3, "{quarter}");
        assert!(t.windows(2).all(|w| w[1][0] >= w[0][0]), "monotone");
    }

    #[test]
    fn a_gradient_map_runs_from_its_first_stop_to_its_last() {
        let t = gradient_map(&[
            (0.0, [0.0, 0.0, 0.0, 1.0]),
            (0.5, [1.0, 0.0, 0.0, 1.0]),
            (1.0, [1.0, 1.0, 1.0, 1.0]),
        ])
        .unwrap();
        assert_eq!(t[0], [0.0, 0.0, 0.0, 1.0]);
        assert_eq!(t[SAMPLES - 1], [1.0, 1.0, 1.0, 1.0]);
        let q = t[256];
        assert!((q[0] - 256.0 / 1023.0 * 2.0).abs() < 1e-4 && q[1] == 0.0);
    }
}
