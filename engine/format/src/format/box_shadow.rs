//! A shadowed box may need a separate clip for its children, or a path for its stroke.
use super::*;

pub(super) fn layer(opacity: f64, clip: Option<([f64; 2], [f64; 4])>) -> Item {
    Item::Push {
        matrix: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
        opacity,
        clip: clip.map(|c| c.0),
        corners: clip.map(|c| c.1),
        grade: None,
        blend: Default::default(),
        blend_space: None,
        mask: None,
        streak: None,
        blur: 0.0,
        warp: None,
        filter: None,
        displace: None,
    }
}

impl Node {
    pub(super) fn shadows(&self) -> Option<Arc<[crate::paint::BoxShadow]>> {
        match self.prop("boxShadow") {
            Some(Param::Fixed(Value::BoxShadow(list))) if !list.is_empty() => Some(list.clone()),
            _ => None,
        }
    }

    pub(super) fn draw_path(&self, place: Place, t: At, cx: &Cx, items: &mut Vec<Item>) {
        let path = self.geometry(t, cx.paths).0;
        let fill = self.color("fill", t);
        let stroke = self.color("stroke", t);
        let geometry = |place, path: Arc<BezPath>, fill, stroke| Item::Geometry {
            place: self.path_place(place, &path, t),
            even_odd: matches!(self.prop("fillRule"), Some(Param::Fixed(Value::Str(s))) if s == "evenodd"),
            path,
            taper: match self.prop("taper") {
                Some(Param::Fixed(Value::Taper(t))) if t.active() => Some(t.clone()),
                _ => None,
            },
            fill,
            stroke,
            style: self.stroke_style(t),
        };
        let Some(shadows) = self.shadows() else {
            items.push(geometry(place, path, fill, stroke));
            return;
        };
        // Keep the path's trim and centred stroke. The shadow sits above the fill
        // inside the box and below the stroke, with opacity applied to the whole.
        let group = place.opacity < 1.0;
        if group {
            items.push(layer(place.opacity, None));
        }
        let place = Place {
            opacity: 1.0,
            ..place
        };
        if fill.is_some() {
            items.push(geometry(place, path.clone(), fill, None));
        }
        items.push(Item::Box {
            place,
            w: self.num("w", t, 100.0),
            h: self.num("h", t, 100.0),
            radius: self.num("radius", t, 0.0),
            corners: self.corners(t),
            shadows: Some(shadows),
            fill: None,
            stroke: None,
            stroke_width: 0.0,
        });
        if stroke.is_some() {
            items.push(geometry(place, path, None, stroke));
        }
        if group {
            items.push(Item::Pop);
        }
    }
}
