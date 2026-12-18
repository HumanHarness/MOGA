//! A gradient, written as CSS writes one (`linear-gradient(…)`, `radial-gradient(…)`), laid over an element's box
//! and interpolated in linear light in either blending colour space. The GPU reads it as a record after the
//! path segments: which kind, an affine from frame pixels to the gradient's own space (a linear gradient runs along x
//! from 0 to 1; a radial one is 1 at its ending shape), then its stops.

use kurbo::Affine;

/// Time interpolation only. The composition and the gradient across the box keep their own spaces.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub(crate) enum KeySpace {
    #[default]
    Srgb,
    Oklab,
    Lch,
}

impl KeySpace {
    /// In and out as premultiplied sRGB, the representation of a solid key.
    pub(crate) fn mix(self, a: crate::Rgba, b: crate::Rgba, t: f32) -> crate::Rgba {
        use color::{HueDirection, Lch, Oklab, PremulColor, Srgb};
        if t == 0. {
            return a;
        }
        if t == 1. {
            return b;
        }
        let a = PremulColor::<Srgb>::new(a);
        let b = PremulColor::<Srgb>::new(b);
        match self {
            Self::Srgb => {
                std::array::from_fn(|i| a.components[i] + (b.components[i] - a.components[i]) * t)
            }
            Self::Oklab => {
                a.convert::<Oklab>()
                    .lerp_rect(b.convert(), t)
                    .convert::<Srgb>()
                    .components
            }
            Self::Lch => {
                let (mut x, mut y) = (a.convert::<Lch>(), b.convert::<Lch>());
                // A neutral or transparent endpoint carries no hue. Borrow its neighbour's.
                if x.components[1].abs() <= 0.001 * x.components[3] {
                    x.components[2] = y.components[2];
                } else if y.components[1].abs() <= 0.001 * y.components[3] {
                    y.components[2] = x.components[2];
                }
                x.lerp(y, t, HueDirection::Shorter)
                    .convert::<Srgb>()
                    .components
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Shape {
    /// the direction it runs in, CSS degrees (0: to top, 90: to right)
    /// (`corner`: toward a corner, x and y each ±1, the angle then depends on the box as CSS has it)
    Linear {
        angle: f64,
        corner: Option<[f64; 2]>,
    },
    /// its centre as a share of the box (or pixels when `px`), and its size
    Radial {
        circle: bool,
        size: Size,
        at: [Pos; 2],
    },
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Size {
    ClosestSide,
    FarthestSide,
    ClosestCorner,
    FarthestCorner,
    /// explicit radii, in pixels or shares of the box's width and height (a circle uses the first)
    Length(Pos, Pos),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Pos {
    Share(f64),
    Px(f64),
}

impl Pos {
    fn of(self, len: f64) -> f64 {
        match self {
            Pos::Share(s) => s * len,
            Pos::Px(p) => p,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Gradient {
    pub shape: Shape,
    /// where along it (0 to 1) and the colour there, sRGB-encoded and straight (not premultiplied)
    pub stops: Vec<(f64, [f32; 4])>,
}

/// A gradient laid over a box: what the GPU reads.
#[derive(Debug, Clone)]
pub struct Laid {
    pub radial: bool,
    /// frame pixels to the gradient's own space
    pub from_px: Affine,
    pub stops: Vec<(f32, [f32; 4])>,
}

/// In local box coordinates, with a premultiplied sRGB colour.
#[derive(Debug, Clone, PartialEq)]
pub struct BoxShadow {
    pub offset: [f32; 2],
    pub blur: f32,
    pub spread: f32,
    pub inset: bool,
    pub color: crate::Rgba,
}

impl BoxShadow {
    pub fn parse(css: &str) -> Result<Vec<Self>, &'static str> {
        if css.trim().eq_ignore_ascii_case("none") {
            return Ok(vec![]);
        }
        let mut shadows = vec![];
        for part in split_commas(css) {
            let mut depth = 0;
            let words = part.split(|c: char| {
                match c {
                    '(' => depth += 1,
                    ')' => depth -= 1,
                    _ => {}
                }
                depth == 0 && c.is_ascii_whitespace()
            });
            let mut inset = false;
            let mut color = None;
            let mut lengths = [0.0; 4];
            let mut n = 0;
            for word in words.filter(|w| !w.is_empty()) {
                if word.eq_ignore_ascii_case("inset") && !inset {
                    inset = true;
                } else if let Ok(v) = word.strip_suffix("px").unwrap_or(word).parse::<f32>() {
                    if !v.is_finite() || v.abs() > 1e5 || n == 4 {
                        return Err("expected up to four lengths within ±100000 px");
                    }
                    lengths[n] = v;
                    n += 1;
                } else if color.is_none() {
                    color = Some(straight(word).ok_or("expected a CSS colour or a length in px")?);
                } else {
                    return Err("expected one colour per shadow");
                }
            }
            let [x, y, blur, spread] = lengths;
            if n < 2 || blur < 0.0 {
                return Err("expected x y, optional non-negative blur and optional spread");
            }
            let [r, g, b, a] = color.unwrap_or([0.0, 0.0, 0.0, 1.0]);
            if a > 0.0 {
                shadows.push(Self {
                    offset: [x, y],
                    blur,
                    spread,
                    inset,
                    color: [r * a, g * a, b * a, a],
                });
            }
        }
        // Keep CSS order (front first) within each side of the box.
        shadows.sort_by_key(|s| s.inset);
        Ok(shadows)
    }
}

/// The top-level commas of `s`, outside parentheses.
fn split_commas(s: &str) -> Vec<&str> {
    let (mut out, mut depth, mut from) = (vec![], 0i32, 0);
    for (i, c) in s.char_indices() {
        match c {
            '(' => depth += 1,
            ')' => depth -= 1,
            ',' if depth == 0 => {
                out.push(s[from..i].trim());
                from = i + 1;
            }
            _ => {}
        }
    }
    out.push(s[from..].trim());
    out
}

/// The last space outside parentheses: a stop's colour and its position.
fn split_stop(s: &str) -> (&str, Option<&str>) {
    let mut depth = 0i32;
    let mut cut = None;
    for (i, c) in s.char_indices() {
        match c {
            '(' => depth += 1,
            ')' => depth -= 1,
            ' ' if depth == 0 => cut = Some(i),
            _ => {}
        }
    }
    match cut {
        Some(i) if s[i + 1..].trim().ends_with('%') || s[i + 1..].trim().ends_with("px") => {
            (s[..i].trim(), Some(s[i + 1..].trim()))
        }
        _ => (s, None),
    }
}

fn straight(css: &str) -> Option<[f32; 4]> {
    if css.trim() == "transparent" {
        return Some([0.0; 4]);
    }
    let c = ::color::parse_color(css.trim()).ok()?;
    Some(c.to_alpha_color::<::color::Srgb>().components)
}

fn length(s: &str) -> Option<Pos> {
    let s = s.trim();
    if let Some(p) = s.strip_suffix('%') {
        return p
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .map(|v| Pos::Share(v / 100.0));
    }
    if let Some(p) = s.strip_suffix("px") {
        return p
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .map(Pos::Px);
    }
    match s {
        "left" | "top" => Some(Pos::Share(0.0)),
        "center" => Some(Pos::Share(0.5)),
        "right" | "bottom" => Some(Pos::Share(1.0)),
        "0" => Some(Pos::Px(0.0)),
        _ => None,
    }
}

fn angle(s: &str) -> Option<(f64, Option<[f64; 2]>)> {
    let s = s.trim();
    if let Some(v) = s.strip_suffix("deg") {
        return v.trim().parse().ok().map(|a| (a, None));
    }
    if let Some(v) = s.strip_suffix("turn") {
        return v.trim().parse::<f64>().ok().map(|t| (t * 360.0, None));
    }
    if let Some(v) = s.strip_suffix("rad") {
        return v.trim().parse::<f64>().ok().map(|r| (r.to_degrees(), None));
    }
    let to = s.strip_prefix("to ")?;
    let (mut x, mut y) = (0.0f64, 0.0f64);
    for w in to.split_whitespace() {
        match w {
            "top" => y = -1.0,
            "bottom" => y = 1.0,
            "left" => x = -1.0,
            "right" => x = 1.0,
            _ => return None,
        }
    }
    let corner = (x != 0.0 && y != 0.0).then_some([x, y]);
    Some((x.atan2(-y).to_degrees(), corner))
}

impl Gradient {
    pub fn is_gradient(css: &str) -> bool {
        let s = css.trim_start();
        s.starts_with("linear-gradient(") || s.starts_with("radial-gradient(")
    }

    pub fn parse(css: &str) -> Result<Gradient, String> {
        let s = css.trim();
        let (radial, body) = if let Some(b) = s.strip_prefix("linear-gradient(") {
            (false, b)
        } else if let Some(b) = s.strip_prefix("radial-gradient(") {
            (true, b)
        } else {
            return Err("not linear-gradient(…) or radial-gradient(…)".into());
        };
        let body = body.strip_suffix(')').ok_or("a gradient ends with `)`")?;
        let mut parts = split_commas(body);
        let mut shape = if radial {
            Shape::Radial {
                circle: false,
                size: Size::FarthestCorner,
                at: [Pos::Share(0.5), Pos::Share(0.5)],
            }
        } else {
            Shape::Linear {
                angle: 180.0,
                corner: None,
            }
        };
        // the first part says the direction or shape when it is not a colour
        if parts
            .first()
            .is_some_and(|p| straight(split_stop(p).0).is_none())
        {
            let head = parts.remove(0);
            shape = if radial {
                radial_head(head)?
            } else {
                let (angle, corner) = angle(head)
                    .filter(|(a, _)| a.is_finite())
                    .ok_or_else(|| format!("`{head}` is not a direction"))?;
                Shape::Linear {
                    angle: angle.rem_euclid(360.0),
                    corner,
                }
            };
        }
        let mut stops: Vec<(Option<f64>, [f32; 4])> = vec![];
        for p in parts {
            let (c, at) = split_stop(p);
            let colour = straight(c)
                .filter(|c| c.iter().all(|v| v.is_finite()))
                .ok_or_else(|| format!("`{c}` is not a colour"))?;
            let at = match at {
                Some(a) => match length(a) {
                    Some(Pos::Share(s)) if (s as f32).is_finite() => Some(s),
                    _ => return Err(format!("`{a}`: a stop's place is a percentage")),
                },
                None => None,
            };
            stops.push((at, colour));
        }
        if stops.len() < 2 {
            return Err("a gradient needs two colours or more".into());
        }
        // CSS: the first and last default to 0 and 100%, the rest spread evenly between placed ones, never backwards
        let n = stops.len();
        if stops[0].0.is_none() {
            stops[0].0 = Some(0.0);
        }
        if stops[n - 1].0.is_none() {
            stops[n - 1].0 = Some(1.0);
        }
        let mut i = 0;
        while i < n {
            if stops[i].0.is_none() {
                let a = i - 1;
                let b = (i..n).find(|&j| stops[j].0.is_some()).unwrap();
                let (pa, pb) = (stops[a].0.unwrap(), stops[b].0.unwrap());
                for (k, s) in stops.iter_mut().enumerate().take(b).skip(i) {
                    s.0 = Some(pa + (pb - pa) * (k - a) as f64 / (b - a) as f64);
                }
                i = b;
            }
            i += 1;
        }
        let mut last = f64::MIN;
        let stops = stops
            .into_iter()
            .map(|(at, c)| {
                last = last.max(at.unwrap());
                (last, c)
            })
            .collect();
        Ok(Gradient { shape, stops })
    }

    /// Keys animate stops. Keep the same coordinate system for the whole interval.
    pub(crate) fn compatible(&self, other: &Self) -> Result<(), &'static str> {
        if self.shape != other.shape {
            return Err("gradient keys need the same kind, direction, size and centre");
        }
        if self.stops.len() != other.stops.len() {
            return Err("gradient keys need the same number of stops");
        }
        Ok(())
    }

    /// Return CSS like the other sampled colours. Keep the direction or radial head as written.
    /// Interpolate like solid colour keys, then give the GPU straight stops.
    pub(crate) fn mix(&self, css: &str, other: &Self, u: f64, space: KeySpace) -> String {
        use std::fmt::Write;
        let (name, body) = css.trim().split_once('(').unwrap();
        let mut result = format!("{name}(");
        let parts = split_commas(body.strip_suffix(')').unwrap());
        if parts.len() > self.stops.len() {
            result.push_str(parts[0]);
            result.push_str(", ");
        }
        for (i, ((pos, a), (end, b))) in self.stops.iter().zip(&other.stops).enumerate() {
            if i > 0 {
                result.push_str(", ");
            }
            let at = (pos + (end - pos) * u) * 100.0;
            let premul = |c: [f32; 4]| {
                color::AlphaColor::<color::Srgb>::new(c)
                    .premultiply()
                    .components
            };
            let mixed = space.mix(premul(*a), premul(*b), u as f32);
            let alpha = mixed[3];
            let channel = |j: usize| if alpha > 0. { mixed[j] / alpha } else { 0. };
            write!(
                result,
                "color(srgb {} {} {} / {alpha}) {at}%",
                channel(0),
                channel(1),
                channel(2)
            )
            .unwrap();
        }
        result.push(')');
        result
    }

    /// Laid over a box w × h whose own space reaches frame pixels through `to_px`.
    pub fn lay(&self, w: f64, h: f64, to_px: Affine) -> Laid {
        let (radial, to_box) = match &self.shape {
            Shape::Linear { angle, corner } => {
                let (dx, dy) = match corner {
                    // toward a corner: the middle of it runs through the other two corners
                    Some([x, y]) => {
                        let (dx, dy) = (x * h, y * w);
                        let n = dx.hypot(dy).max(1e-9);
                        (dx / n, dy / n)
                    }
                    None => {
                        let a = angle.to_radians();
                        (a.sin(), -a.cos())
                    }
                };
                // CSS: the gradient line passes through the centre, as long as the box's extent along it
                let len = (w * dx).abs() + (h * dy).abs();
                let len = len.max(1e-9);
                // t = ((p − c)·d) / len + 0.5
                (
                    false,
                    Affine::new([
                        dx / len,
                        0.0,
                        dy / len,
                        0.0,
                        0.5 - (w / 2.0 * dx + h / 2.0 * dy) / len,
                        0.0,
                    ]),
                )
            }
            Shape::Radial { circle, size, at } => {
                let (cx, cy) = (at[0].of(w), at[1].of(h));
                let (l, r, t, b) = (cx.abs(), (w - cx).abs(), cy.abs(), (h - cy).abs());
                let (near_x, far_x, near_y, far_y) = (l.min(r), l.max(r), t.min(b), t.max(b));
                let (rx, ry) = match (size, circle) {
                    (Size::Length(a, b), false) => (a.of(w), b.of(h)),
                    (Size::Length(a, _), true) => (a.of(w), a.of(w)),
                    (Size::ClosestSide, false) => (near_x, near_y),
                    (Size::FarthestSide, false) => (far_x, far_y),
                    (Size::ClosestSide, true) => (near_x.min(near_y), near_x.min(near_y)),
                    (Size::FarthestSide, true) => (far_x.max(far_y), far_x.max(far_y)),
                    (Size::ClosestCorner, true) => (near_x.hypot(near_y), near_x.hypot(near_y)),
                    (Size::FarthestCorner, true) => (far_x.hypot(far_y), far_x.hypot(far_y)),
                    // an ellipse through the corner, with the sides' proportions
                    (Size::ClosestCorner, false) => (near_x * 2f64.sqrt(), near_y * 2f64.sqrt()),
                    (Size::FarthestCorner, false) => (far_x * 2f64.sqrt(), far_y * 2f64.sqrt()),
                };
                let (rx, ry) = (rx.max(1e-9), ry.max(1e-9));
                (
                    true,
                    Affine::new([1.0 / rx, 0.0, 0.0, 1.0 / ry, -cx / rx, -cy / ry]),
                )
            }
        };
        Laid {
            radial,
            from_px: to_box * to_px.inverse(),
            stops: self.stops.iter().map(|(a, c)| (*a as f32, *c)).collect(),
        }
    }

    /// A single colour standing in for it (its stops averaged), premultiplied as `crate::color` gives one.
    pub fn average(&self) -> [f32; 4] {
        let n = self.stops.len() as f32;
        let mut s = [0.0f32; 4];
        for (_, c) in &self.stops {
            for i in 0..3 {
                s[i] += c[i] * c[3] / n;
            }
            s[3] += c[3] / n;
        }
        s
    }
}

fn radial_head(head: &str) -> Result<Shape, String> {
    let (shape_part, at_part) = match head.find(" at ").map(|i| (&head[..i], &head[i + 4..])) {
        Some(x) => x,
        None if head.starts_with("at ") => ("", &head[3..]),
        None => (head, ""),
    };
    let mut circle = false;
    let mut size = Size::FarthestCorner;
    let mut lengths = vec![];
    for w in shape_part.split_whitespace() {
        match w {
            "circle" => circle = true,
            "ellipse" => {}
            "closest-side" => size = Size::ClosestSide,
            "farthest-side" => size = Size::FarthestSide,
            "closest-corner" => size = Size::ClosestCorner,
            "farthest-corner" => size = Size::FarthestCorner,
            _ => match length(w) {
                Some(p) if w.ends_with('%') || w.ends_with("px") => lengths.push(p),
                _ => return Err(format!("`{w}` is not a radial gradient's shape or size")),
            },
        }
    }
    match lengths[..] {
        [r] => {
            circle = true;
            size = Size::Length(r, r);
        }
        [a, b] => size = Size::Length(a, b),
        _ => {}
    }
    let mut at = [Pos::Share(0.5), Pos::Share(0.5)];
    let words: Vec<&str> = at_part.split_whitespace().collect();
    match words[..] {
        [] => {}
        [one] => {
            let p = length(one).ok_or_else(|| format!("`{one}` is not a position"))?;
            if matches!(one, "top" | "bottom") {
                at[1] = p;
            } else {
                at[0] = p;
            }
        }
        [x, y] => {
            let (x, y) = if matches!(x, "top" | "bottom") || matches!(y, "left" | "right") {
                (y, x)
            } else {
                (x, y)
            };
            at = [
                length(x).ok_or_else(|| format!("`{x}` is not a position"))?,
                length(y).ok_or_else(|| format!("`{y}` is not a position"))?,
            ];
        }
        _ => return Err(format!("`{at_part}` is not a position")),
    }
    Ok(Shape::Radial { circle, size, at })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_gradient_is_read_as_css_writes_it() {
        let g = Gradient::parse("linear-gradient(90deg, #ff0000, rgba(0, 0, 255, 0.5) 80%, white)")
            .unwrap();
        assert_eq!(
            g.shape,
            Shape::Linear {
                angle: 90.0,
                corner: None
            }
        );
        assert_eq!(
            g.stops.iter().map(|s| s.0).collect::<Vec<_>>(),
            [0.0, 0.8, 1.0]
        );
        assert_eq!(g.stops[1].1, [0.0, 0.0, 1.0, 0.5]);
        let g = Gradient::parse("linear-gradient(#000, #111, #222, #fff 90%)").unwrap();
        assert_eq!(
            g.shape,
            Shape::Linear {
                angle: 180.0,
                corner: None
            }
        );
        assert!((g.stops[1].0 - 0.3).abs() < 1e-9 && (g.stops[2].0 - 0.6).abs() < 1e-9);
        let g =
            Gradient::parse("radial-gradient(circle at 30% 0%, #fff, transparent 70%)").unwrap();
        assert_eq!(
            g.shape,
            Shape::Radial {
                circle: true,
                size: Size::FarthestCorner,
                at: [Pos::Share(0.3), Pos::Share(0.0)]
            }
        );
        let g = Gradient::parse("radial-gradient(60% 80% at 0% 100%,#0b5a38,#010d06 70%)").unwrap();
        let l = g.lay(200.0, 100.0, Affine::IDENTITY);
        let r = |x: f64, y: f64| (l.from_px * kurbo::Point::new(x, y)).to_vec2().hypot();
        assert!((r(120.0, 100.0) - 1.0).abs() < 1e-9 && (r(0.0, 20.0) - 1.0).abs() < 1e-9);
        assert!(Gradient::parse("linear-gradient(sideways, #fff, #000)").is_err());
        assert!(Gradient::parse("linear-gradient(#fff)").is_err());
    }

    #[test]
    fn a_gradient_laid_over_a_box_runs_across_it() {
        // to right over a 200 × 100 box placed at (50, 10): 0 at its left edge, 1 at its right
        let g = Gradient::parse("linear-gradient(to right, #000, #fff)").unwrap();
        let l = g.lay(200.0, 100.0, Affine::translate((50.0, 10.0)));
        let t = |x: f64, y: f64| (l.from_px * kurbo::Point::new(x, y)).x;
        assert!((t(50.0, 30.0) - 0.0).abs() < 1e-9 && (t(250.0, 90.0) - 1.0).abs() < 1e-9);
        // a circle at the centre reaching the corner
        let g = Gradient::parse("radial-gradient(circle, #000, #fff)").unwrap();
        let l = g.lay(200.0, 100.0, Affine::IDENTITY);
        let r = |x: f64, y: f64| (l.from_px * kurbo::Point::new(x, y)).to_vec2().hypot();
        assert!(r(100.0, 50.0).abs() < 1e-9 && (r(200.0, 100.0) - 1.0).abs() < 1e-9);
    }
}
