//! Colour glyphs (COLR, as Noto Color Emoji draws its emoji) drawn as what they are: each layer is the outline of a
//! glyph filled with a colour or a gradient, so an emoji stays sharp at any size and draws the same on every platform,
//! through the same path pipeline as text. Read with skrifa's COLR traversal; what the path pipeline cannot draw yet is
//! said in [`ColourGlyph::approximated`], not left out silently.

use kurbo::{Affine, BezPath, Point};
use skrifa::color::{Brush, ColorPainter, ColorStop, CompositeMode, Extend, Transform};
use skrifa::instance::{LocationRef, NormalizedCoord, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::raw::TableProvider;
use skrifa::raw::types::BoundingBox;
use skrifa::{FontRef, GlyphId, MetadataProvider};

use crate::Rgba;
use crate::paint::Laid;

/// One filled layer of a colour glyph, in pixels at its size, y down, its origin on the baseline.
#[derive(Debug, Clone)]
pub struct Layer {
    pub path: BezPath,
    pub fill: Fill,
}

#[derive(Debug, Clone)]
pub enum Fill {
    /// a palette colour, premultiplied
    Colour(Rgba),
    /// the text's own colour times this alpha (palette entry 0xFFFF)
    Text(f32),
    /// a gradient, its `from_px` from the glyph's pixels
    Gradient(Laid),
}

/// A colour glyph's layers, back to front.
#[derive(Debug, Clone, Default)]
pub struct ColourGlyph {
    pub layers: Vec<Layer>,
    pub approximated: Vec<&'static str>,
}

/// The glyph `glyph` of the face as colour layers at `size` px; None when the face draws it as a plain outline.
pub fn colour_glyph(
    data: &[u8],
    index: u32,
    glyph: u32,
    size: f32,
    coords: &[i16],
) -> Option<ColourGlyph> {
    let font = FontRef::from_index(data, index).ok()?;
    let colour = font.color_glyphs().get(GlyphId::new(glyph))?;
    let upem = font.head().ok().map_or(1000.0, |h| h.units_per_em() as f64);
    let coords: Vec<NormalizedCoord> = coords
        .iter()
        .map(|&c| NormalizedCoord::from_bits(c))
        .collect();
    let palette = skrifa::color::ColorPalettes::new(&font)
        .get(0)
        .map(|p| {
            p.colors()
                .iter()
                .map(|c| [c.red, c.green, c.blue, c.alpha].map(|v| v as f32 / 255.0))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let s = size as f64 / upem;
    let mut painter = Painter {
        font: &font,
        coords: &coords,
        palette,
        to_px: Affine::new([s, 0.0, 0.0, -s, 0.0, 0.0]),
        transforms: vec![Affine::IDENTITY],
        clips: vec![],
        layers: vec![],
        out: ColourGlyph::default(),
    };
    colour.paint(LocationRef::new(&coords), &mut painter).ok()?;
    Some(painter.out)
}

struct Painter<'a> {
    font: &'a FontRef<'a>,
    coords: &'a [NormalizedCoord],
    /// the first palette's colours, straight
    palette: Vec<[f32; 4]>,
    /// font units, y up, to pixels, y down
    to_px: Affine,
    /// font units of the paint being read to font units of the glyph
    transforms: Vec<Affine>,
    /// the outline each clip pushed, in pixels (None for a clip box: the glyph's own bounds, which clip nothing drawn
    /// inside them)
    clips: Vec<Option<BezPath>>,
    layers: Vec<CompositeMode>,
    out: ColourGlyph,
}

impl Painter<'_> {
    fn note(&mut self, what: &'static str) {
        if !self.out.approximated.contains(&what) {
            self.out.approximated.push(what);
        }
    }

    /// Brush space to pixels.
    fn here(&self) -> Affine {
        self.to_px * *self.transforms.last().unwrap_or(&Affine::IDENTITY)
    }

    fn colour(&self, palette_index: u16, alpha: f32) -> Option<[f32; 4]> {
        let [r, g, b, a] = *self.palette.get(palette_index as usize)?;
        Some([r, g, b, (a * alpha).clamp(0.0, 1.0)])
    }

    fn stops(
        &mut self,
        stops: &[ColorStop],
        extend: Extend,
        map: impl Fn(f32) -> f32,
    ) -> Vec<(f32, [f32; 4])> {
        if extend != Extend::Pad {
            self.note("repeated and reflected gradients are drawn padded");
        }
        stops
            .iter()
            .map(|s| {
                let c = if s.palette_index == 0xFFFF {
                    self.note("gradients in the text's colour are drawn black");
                    Some([0.0, 0.0, 0.0, s.alpha])
                } else {
                    self.colour(s.palette_index, s.alpha)
                };
                (map(s.offset).clamp(0.0, 1.0), c.unwrap_or([0.0; 4]))
            })
            .collect()
    }
}

/// Draws an outline in font units, y up.
struct Pen(BezPath);

impl OutlinePen for Pen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to((x as f64, y as f64));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to((x as f64, y as f64));
    }
    fn quad_to(&mut self, cx: f32, cy: f32, x: f32, y: f32) {
        self.0.quad_to((cx as f64, cy as f64), (x as f64, y as f64));
    }
    fn curve_to(&mut self, c0x: f32, c0y: f32, c1x: f32, c1y: f32, x: f32, y: f32) {
        self.0.curve_to(
            (c0x as f64, c0y as f64),
            (c1x as f64, c1y as f64),
            (x as f64, y as f64),
        );
    }
    fn close(&mut self) {
        self.0.close_path();
    }
}

fn point(p: skrifa::raw::types::Point<f32>) -> Point {
    Point::new(p.x as f64, p.y as f64)
}

impl ColorPainter for Painter<'_> {
    fn push_transform(&mut self, t: Transform) {
        let top = *self.transforms.last().unwrap_or(&Affine::IDENTITY);
        let t = Affine::new([t.xx, t.yx, t.xy, t.yy, t.dx, t.dy].map(f64::from));
        self.transforms.push(top * t);
    }

    fn pop_transform(&mut self) {
        self.transforms.pop();
    }

    fn push_clip_glyph(&mut self, glyph: GlyphId) {
        let mut pen = Pen(BezPath::new());
        if let Some(g) = self.font.outline_glyphs().get(glyph) {
            let _ = g.draw(
                DrawSettings::unhinted(Size::unscaled(), LocationRef::new(self.coords)),
                &mut pen,
            );
        }
        if self.clips.iter().any(Option::is_some) {
            self.note("a glyph clipped by another is drawn by the inner one alone");
        }
        self.clips.push(Some(self.here() * pen.0));
    }

    fn push_clip_box(&mut self, _clip_box: BoundingBox<f32>) {
        self.clips.push(None);
    }

    fn pop_clip(&mut self) {
        self.clips.pop();
    }

    fn fill(&mut self, brush: Brush<'_>) {
        // a composite other than source-over (shading laid in, or soft light) is left out rather than drawn over
        // what it composites with
        if self.layers.iter().any(|m| *m != CompositeMode::SrcOver) {
            self.note("composited layers (shading, soft light) are left out");
            return;
        }
        let Some(path) = self.clips.iter().rev().find_map(|c| c.clone()) else {
            self.note("a fill with no glyph to clip it is left out");
            return;
        };
        let here = self.here();
        let fill = match brush {
            Brush::Solid {
                palette_index: 0xFFFF,
                alpha,
            } => Fill::Text(alpha),
            Brush::Solid {
                palette_index,
                alpha,
            } => match self.colour(palette_index, alpha) {
                Some([r, g, b, a]) => Fill::Colour([r * a, g * a, b * a, a]),
                None => return,
            },
            Brush::LinearGradient {
                p0,
                p1,
                color_stops,
                extend,
            } => {
                let (a, b) = (point(p0), point(p1));
                let (dx, dy) = (b.x - a.x, b.y - a.y);
                let l2 = (dx * dx + dy * dy).max(1e-12);
                let to_g =
                    Affine::new([dx / l2, 0.0, dy / l2, 0.0, -(a.x * dx + a.y * dy) / l2, 0.0]);
                Fill::Gradient(Laid {
                    radial: false,
                    from_px: to_g * here.inverse(),
                    stops: self.stops(color_stops, extend, |t| t),
                })
            }
            Brush::RadialGradient {
                c0,
                r0,
                c1,
                r1,
                color_stops,
                extend,
            } => {
                let (c0, c1) = (point(c0), point(c1));
                let (r0, r1) = (r0 as f64, (r1 as f64).max(1e-9));
                if (c0 - c1).hypot() > 1e-3 * r1 {
                    self.note("two-point radial gradients are drawn about their end circle");
                }
                // the gradient's t at radius r is (r - r0) / (r1 - r0); the engine's is r / r1
                let span = r1 - r0;
                let to_g = Affine::new([1.0 / r1, 0.0, 0.0, 1.0 / r1, -c1.x / r1, -c1.y / r1]);
                Fill::Gradient(Laid {
                    radial: true,
                    from_px: to_g * here.inverse(),
                    stops: self.stops(color_stops, extend, |t| {
                        ((r0 + t as f64 * span) / r1) as f32
                    }),
                })
            }
            Brush::SweepGradient { color_stops, .. } => {
                self.note("sweep gradients are drawn as their average colour");
                let n = color_stops.len().max(1) as f32;
                let mut sum = [0.0f32; 4];
                for s in color_stops {
                    if let Some([r, g, b, a]) = self.colour(s.palette_index, s.alpha) {
                        for (o, v) in sum.iter_mut().zip([r * a, g * a, b * a, a]) {
                            *o += v / n;
                        }
                    }
                }
                Fill::Colour(sum)
            }
        };
        self.out.layers.push(Layer { path, fill });
    }

    fn push_layer(&mut self, mode: CompositeMode) {
        self.layers.push(mode);
    }

    fn pop_layer(&mut self) {
        self.layers.pop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Noto Color Emoji (OFL) cut down to 😀 🎉 ❤ (fixture/fonts/README.md).
    const EMOJI: &[u8] = include_bytes!("../fixture/fonts/noto-color-emoji-subset.ttf");

    fn glyph(c: char) -> u32 {
        FontRef::new(EMOJI)
            .unwrap()
            .charmap()
            .map(c)
            .unwrap()
            .to_u32()
    }

    #[test]
    fn an_emoji_is_read_as_filled_glyph_outlines_within_its_em() {
        let g = colour_glyph(EMOJI, 0, glyph('😀'), 100.0, &[]).expect("a colour glyph");
        assert!(g.layers.len() > 3, "{}", g.layers.len());
        // the face: its layers lie in the em square above the baseline, y down
        for l in &g.layers {
            let b = kurbo::Shape::bounding_box(&l.path);
            assert!(
                b.x0 > -10.0 && b.x1 < 140.0 && b.y0 > -110.0 && b.y1 < 30.0,
                "{b:?}"
            );
        }
        assert!(g.layers.iter().any(|l| matches!(l.fill, Fill::Gradient(_))));
        // twice the size, twice as far
        let big = colour_glyph(EMOJI, 0, glyph('😀'), 200.0, &[]).unwrap();
        let (a, b) = (
            kurbo::Shape::bounding_box(&g.layers[0].path),
            kurbo::Shape::bounding_box(&big.layers[0].path),
        );
        assert!((b.width() - 2.0 * a.width()).abs() < 1e-6);
    }

    #[test]
    fn a_plain_glyph_is_not_a_colour_glyph() {
        let font = FontRef::new(EMOJI).unwrap();
        let space = font.charmap().map(' ').map(|g| g.to_u32());
        assert!(space.is_none_or(|g| colour_glyph(EMOJI, 0, g, 16.0, &[]).is_none()));
    }
}
