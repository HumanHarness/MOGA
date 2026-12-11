//! The M3 Expressive shapes, as `<m3e-shape>` draws them (packages/m3e/m3e-shape/shapes.ts): every shape is 120 points
//! around its centre in [-1, 1], so two shapes morph point by point. The points come from the component's own code
//! (engine/shapes-table.ts writes m3e-shapes.json); this file only morphs and places them, as `pointsPath` does.

use std::collections::HashMap;
use std::sync::OnceLock;

use kurbo::BezPath;

fn table() -> &'static HashMap<String, Vec<f64>> {
    static TABLE: OnceLock<HashMap<String, Vec<f64>>> = OnceLock::new();
    TABLE.get_or_init(|| {
        serde_json::from_str(include_str!("m3e-shapes.json")).expect("m3e-shapes.json")
    })
}

/// The outline of `from` morphed `morph` of the way to `to` (past 1 overshoots), filling a w × h box, turned `rotate`
/// degrees about its centre; `ends` stretches only its middle, keeping its ends round. None for an unknown shape.
pub fn outline(
    from: &str,
    to: &str,
    morph: f64,
    w: f64,
    h: f64,
    rotate: f64,
    ends: bool,
) -> Option<BezPath> {
    let (a, b) = (table().get(from)?, table().get(to)?);
    let (sin, cos) = rotate.to_radians().sin_cos();
    let r = w.min(h) / 2.0;
    let ends = ends && w != h;
    let (gap_x, gap_y) = if ends {
        ((w / 2.0 - r).max(0.0), (h / 2.0 - r).max(0.0))
    } else {
        (0.0, 0.0)
    };
    // points within this much of the middle are spread across the gap, so the long sides stay straight
    let side = |v: f64| (v / 0.02).clamp(-1.0, 1.0);
    let mut path = BezPath::new();
    for i in 0..a.len() / 2 {
        let x = a[2 * i] + (b[2 * i] - a[2 * i]) * morph;
        let y = a[2 * i + 1] + (b[2 * i + 1] - a[2 * i + 1]) * morph;
        let (tx, ty) = (x * cos - y * sin, x * sin + y * cos);
        let p = if ends {
            (
                tx * r + side(tx) * gap_x + w / 2.0,
                ty * r + side(ty) * gap_y + h / 2.0,
            )
        } else {
            (tx * (w / 2.0) + w / 2.0, ty * (h / 2.0) + h / 2.0)
        };
        if i == 0 {
            path.move_to(p);
        } else {
            path.line_to(p);
        }
    }
    path.close_path();
    Some(path)
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_shape_has_120_points_in_the_unit_square() {
        for (name, pts) in super::table() {
            assert_eq!(pts.len(), 240, "{name}");
            assert!(pts.iter().all(|v| v.abs() <= 1.0 + 1e-6), "{name}");
        }
    }

    #[test]
    fn a_shape_fills_its_box() {
        let p = super::outline("circle", "circle", 0.0, 100.0, 50.0, 0.0, false).unwrap();
        let b = kurbo::Shape::bounding_box(&p);
        assert!(
            (b.width() - 100.0).abs() < 0.5 && (b.height() - 50.0).abs() < 0.5,
            "{b:?}"
        );
    }
}
