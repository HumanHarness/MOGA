//! Colour glyphs (COLR, as Noto Color Emoji draws its emoji) drawn as what they are: each layer is the outline of a
//! glyph filled with a colour or a gradient, so an emoji stays sharp at any size and draws the same on every platform,
//! through the same path pipeline as text. Read with skrifa's COLR traversal; what the path pipeline cannot draw yet is
//! said in [`ColourGlyph::approximated`], not left out silently. Composited layers become the engine's own layers
//! ([`Step`]): a Porter-Duff composite an alpha mask, multiply, screen and plus blended layers, and other separable
//! blends over flat colours (Noto's flags lay soft light over their stripes) folded into the fills.

use kurbo::{Affine, BezPath, Point, Shape};
use skrifa::color::{Brush, ColorPainter, ColorStop, CompositeMode, Extend, Transform};
use skrifa::instance::{LocationRef, NormalizedCoord, Size};
use skrifa::outline::{DrawSettings, OutlinePen};
use skrifa::raw::TableProvider;
use skrifa::raw::types::BoundingBox;
use skrifa::{FontRef, GlyphId, MetadataProvider};

use crate::Rgba;
use crate::paint::Laid;
use crate::scene::{LayerBlend, MaskMode};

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

/// One step of drawing a colour glyph, as the engine's ops draw it.
#[derive(Debug, Clone)]
pub enum Step {
    Fill(Layer),
    /// What follows, up to the matching [`Step::Pop`], is drawn into a layer of its own and laid over what is under
    /// it with `blend`; with a `mask`, what comes before [`Step::MaskEnd`] is the mask and only shapes what follows.
    Push {
        blend: LayerBlend,
        mask: Option<MaskMode>,
    },
    MaskEnd,
    Pop,
}

/// A colour glyph's steps, back to front.
#[derive(Debug, Clone, Default)]
pub struct ColourGlyph {
    pub steps: Vec<Step>,
    pub approximated: Vec<&'static str>,
}

impl ColourGlyph {
    /// Its filled layers, in the order they are drawn.
    pub fn layers(&self) -> impl Iterator<Item = &Layer> {
        self.steps.iter().filter_map(|s| match s {
            Step::Fill(l) => Some(l),
            _ => None,
        })
    }
}

/// What a glyph's paint graph is read into before it is laid out as [`Step`]s: a composite is only known to be one
/// once both its backdrop and its source are read.
enum Piece {
    Fill(Layer),
    /// a composite's source, read and waiting for its backdrop's layer to close
    Source(CompositeMode, Vec<Piece>),
    Composite {
        backdrop: Vec<Piece>,
        mode: CompositeMode,
        source: Vec<Piece>,
    },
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
        canvas: (Affine::new([s, 0.0, 0.0, -s, 0.0, 0.0])
            * kurbo::Rect::new(-upem, -upem, 2.0 * upem, 2.0 * upem).to_path(0.1)),
        frames: vec![(CompositeMode::SrcOver, vec![])],
        out: ColourGlyph::default(),
    };
    colour.paint(LocationRef::new(&coords), &mut painter).ok()?;
    let (_, pieces) = painter.frames.swap_remove(0);
    let mut out = painter.out;
    let mut steps = vec![];
    lay(pieces, &mut steps, &mut out.approximated);
    out.steps = steps;
    Some(out)
}

/// Lays pieces out as steps. Porter-Duff composites become alpha masks: `SrcIn` is the source shown where the backdrop
/// is, which is the source masked by the backdrop. Blends the engine has (multiply, screen, plus) are layers laid
/// over the backdrop inside a layer of their own, so they blend with the glyph alone.
fn lay(pieces: Vec<Piece>, steps: &mut Vec<Step>, notes: &mut Vec<&'static str>) {
    fn masked(
        mode: MaskMode,
        mask: Vec<Piece>,
        content: Vec<Piece>,
        steps: &mut Vec<Step>,
        notes: &mut Vec<&'static str>,
    ) {
        steps.push(Step::Push {
            blend: LayerBlend::Normal,
            mask: Some(mode),
        });
        lay(mask, steps, notes);
        steps.push(Step::MaskEnd);
        lay(content, steps, notes);
        steps.push(Step::Pop);
    }
    fn blended(
        blend: LayerBlend,
        backdrop: Vec<Piece>,
        source: Vec<Piece>,
        steps: &mut Vec<Step>,
        notes: &mut Vec<&'static str>,
    ) {
        steps.push(Step::Push {
            blend: LayerBlend::Normal,
            mask: None,
        });
        lay(backdrop, steps, notes);
        steps.push(Step::Push { blend, mask: None });
        lay(source, steps, notes);
        steps.extend([Step::Pop, Step::Pop]);
    }
    for p in pieces {
        let (backdrop, mode, source) = match p {
            Piece::Fill(l) => {
                steps.push(Step::Fill(l));
                continue;
            }
            // a source whose backdrop never closed: drawn over what came before
            Piece::Source(_, source) => {
                lay(source, steps, notes);
                continue;
            }
            Piece::Composite {
                backdrop,
                mode,
                source,
            } => (backdrop, mode, source),
        };
        use CompositeMode as C;
        match mode {
            C::Clear => {}
            C::Src => lay(source, steps, notes),
            C::Dest => lay(backdrop, steps, notes),
            C::SrcOver => {
                lay(backdrop, steps, notes);
                lay(source, steps, notes);
            }
            C::DestOver => {
                lay(source, steps, notes);
                lay(backdrop, steps, notes);
            }
            C::SrcIn => masked(MaskMode::Alpha, backdrop, source, steps, notes),
            C::DestIn => masked(MaskMode::Alpha, source, backdrop, steps, notes),
            C::SrcOut => masked(MaskMode::Inverse, backdrop, source, steps, notes),
            C::DestOut => masked(MaskMode::Inverse, source, backdrop, steps, notes),
            C::SrcAtop | C::DestAtop | C::Xor => {
                let (under, over) = if mode == C::DestAtop {
                    (source, backdrop)
                } else {
                    (backdrop, source)
                };
                let shown = if mode == C::Xor {
                    MaskMode::Inverse
                } else {
                    MaskMode::Alpha
                };
                // the one underneath (outside the other, for xor), then the other where the one underneath is
                // (or is not); exact over an opaque backdrop
                if mode == C::Xor {
                    masked(MaskMode::Inverse, copy(&over), copy(&under), steps, notes);
                } else {
                    lay(copy(&under), steps, notes);
                }
                masked(shown, under, over, steps, notes);
            }
            C::Plus => blended(LayerBlend::Add, backdrop, source, steps, notes),
            C::Multiply => blended(LayerBlend::Multiply, backdrop, source, steps, notes),
            C::Screen => blended(LayerBlend::Screen, backdrop, source, steps, notes),
            _ => {
                if let Some((folded, whole)) = fold_blend(mode, &backdrop, &source) {
                    if !whole {
                        const PART: &str = "a blend over a gradient or a nested composite leaves that part unblended";
                        if !notes.contains(&PART) {
                            notes.push(PART);
                        }
                    }
                    lay(folded, steps, notes);
                    continue;
                }
                const UNBLENDED: &str = "layers blended in ways the engine does not blend (soft light, overlay, …) are left out";
                if !notes.contains(&UNBLENDED) {
                    notes.push(UNBLENDED);
                }
                lay(backdrop, steps, notes);
            }
        }
    }
}

/// A blend the engine has no layer mode for, folded into the fills when it can be: over a backdrop of flat colours,
/// a flat colour or a gradient blended with each colour is again a flat colour or a gradient (Noto's flags lay a
/// soft-light wave over their stripes so). Each backdrop shape is drawn in its colour blended with the source, which
/// is exact where the shapes are opaque. Backdrop pieces that are not flat colours are drawn as they are; the bool
/// says whether every one was folded.
fn fold_blend(
    mode: CompositeMode,
    backdrop: &[Piece],
    source: &[Piece],
) -> Option<(Vec<Piece>, bool)> {
    // the source, seen only where the backdrop is: as a SrcIn masked by the backdrop's own shapes, or covering them
    let fill = match source {
        [
            Piece::Composite {
                backdrop: mask,
                mode: CompositeMode::SrcIn,
                source: inner,
            },
        ] => match (same(mask, backdrop), inner.as_slice()) {
            (true, [Piece::Fill(l)]) => &l.fill,
            _ => return None,
        },
        _ => return None,
    };
    let blend: fn(f32, f32) -> f32 = match mode {
        CompositeMode::Multiply => |b, s| b * s,
        CompositeMode::Screen => |b, s| b + s - b * s,
        CompositeMode::Overlay => |b, s| hard_light(s, b),
        CompositeMode::Darken => f32::min,
        CompositeMode::Lighten => f32::max,
        CompositeMode::ColorDodge => |b, s| {
            if b <= 0.0 {
                0.0
            } else if s >= 1.0 {
                1.0
            } else {
                (b / (1.0 - s)).min(1.0)
            }
        },
        CompositeMode::ColorBurn => |b, s| {
            if b >= 1.0 {
                1.0
            } else if s <= 0.0 {
                0.0
            } else {
                1.0 - ((1.0 - b) / s).min(1.0)
            }
        },
        CompositeMode::HardLight => hard_light,
        CompositeMode::SoftLight => |b, s| {
            if s <= 0.5 {
                b - (1.0 - 2.0 * s) * b * (1.0 - b)
            } else {
                let d = if b <= 0.25 {
                    ((16.0 * b - 12.0) * b + 4.0) * b
                } else {
                    b.sqrt()
                };
                b + (2.0 * s - 1.0) * (d - b)
            }
        },
        CompositeMode::Difference => |b, s| (b - s).abs(),
        CompositeMode::Exclusion => |b, s| b + s - 2.0 * b * s,
        _ => return None,
    };
    // backdrop premultiplied, source straight: the W3C compositing of a separable blend, back to straight
    let mix = |d: Rgba, src: [f32; 4]| -> [f32; 4] {
        // the source is masked by the backdrop (SrcIn): it reaches as far as the backdrop's own alpha
        let (da, sa) = (d[3], src[3] * d[3]);
        let ra = sa + da - sa * da;
        let mut out = [0.0, 0.0, 0.0, ra];
        for i in 0..3 {
            let cb = if da > 0.0 { d[i] / da } else { 0.0 };
            let c = src[i] * sa * (1.0 - da) + d[i] * (1.0 - sa) + sa * da * blend(cb, src[i]);
            out[i] = if ra > 0.0 {
                (c / ra).clamp(0.0, 1.0)
            } else {
                0.0
            };
        }
        out
    };
    let premul = |[r, g, b, a]: [f32; 4]| [r * a, g * a, b * a, a];
    let mut whole = true;
    let folded = backdrop
        .iter()
        .map(|p| {
            let (path, d) = match p {
                Piece::Fill(Layer {
                    path,
                    fill: Fill::Colour(d),
                }) => (path, *d),
                p => {
                    whole = false;
                    return Some(copy(std::slice::from_ref(p)).remove(0));
                }
            };
            let fill = match fill {
                Fill::Colour(c) => {
                    let a = c[3];
                    let straight = if a > 0.0 {
                        [c[0] / a, c[1] / a, c[2] / a, a]
                    } else {
                        [0.0; 4]
                    };
                    Fill::Colour(premul(mix(d, straight)))
                }
                Fill::Gradient(g) => {
                    // the blend bends the ramp between stops: sampled finely enough to follow it
                    let mut at: Vec<f32> = (0..=32).map(|i| i as f32 / 32.0).collect();
                    at.extend(g.stops.iter().map(|s| s.0));
                    at.sort_by(f32::total_cmp);
                    at.dedup();
                    Fill::Gradient(Laid {
                        stops: at
                            .into_iter()
                            .map(|t| (t, mix(d, ramp(&g.stops, t))))
                            .collect(),
                        ..g.clone()
                    })
                }
                Fill::Text(_) => return None,
            };
            Some(Piece::Fill(Layer {
                path: path.clone(),
                fill,
            }))
        })
        .collect::<Option<Vec<_>>>()?;
    Some((folded, whole))
}

/// Whether two pieces draw the same shapes (the source of Noto's blends is masked by a copy of its backdrop).
fn same(a: &[Piece], b: &[Piece]) -> bool {
    a.len() == b.len()
        && a.iter().zip(b).all(|(a, b)| match (a, b) {
            (Piece::Fill(a), Piece::Fill(b)) => a.path == b.path,
            (Piece::Source(_, a), Piece::Source(_, b)) => same(a, b),
            (
                Piece::Composite {
                    backdrop: ab,
                    source: asrc,
                    ..
                },
                Piece::Composite {
                    backdrop: bb,
                    source: bsrc,
                    ..
                },
            ) => same(ab, bb) && same(asrc, bsrc),
            _ => false,
        })
}

fn hard_light(b: f32, s: f32) -> f32 {
    if s <= 0.5 {
        b * 2.0 * s
    } else {
        let s = 2.0 * s - 1.0;
        b + s - b * s
    }
}

/// A gradient's straight colour at `t`, padded.
fn ramp(stops: &[(f32, [f32; 4])], t: f32) -> [f32; 4] {
    let (Some(first), Some(last)) = (stops.first(), stops.last()) else {
        return [0.0; 4];
    };
    if t <= first.0 {
        return first.1;
    }
    for w in stops.windows(2) {
        let ((t0, c0), (t1, c1)) = (w[0], w[1]);
        if t <= t1 {
            let k = if t1 > t0 { (t - t0) / (t1 - t0) } else { 1.0 };
            return std::array::from_fn(|i| c0[i] + (c1[i] - c0[i]) * k);
        }
    }
    last.1
}

fn copy(pieces: &[Piece]) -> Vec<Piece> {
    pieces
        .iter()
        .map(|p| match p {
            Piece::Fill(l) => Piece::Fill(l.clone()),
            Piece::Source(m, s) => Piece::Source(*m, copy(s)),
            Piece::Composite {
                backdrop,
                mode,
                source,
            } => Piece::Composite {
                backdrop: copy(backdrop),
                mode: *mode,
                source: copy(source),
            },
        })
        .collect()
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
    clips: Vec<(bool, BezPath)>,
    /// what an unclipped fill covers when no clip box is given: a generous em square about the origin, in pixels
    canvas: BezPath,
    /// each composite layer open, by its mode, with what is drawn into it; the first is the glyph itself
    frames: Vec<(CompositeMode, Vec<Piece>)>,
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
        if self.clips.iter().any(|c| c.0) {
            self.note("a glyph clipped by another is drawn by the inner one alone");
        }
        self.clips.push((true, self.here() * pen.0));
    }

    fn push_clip_box(&mut self, b: BoundingBox<f32>) {
        let r = kurbo::Rect::new(
            b.x_min as f64,
            b.y_min as f64,
            b.x_max as f64,
            b.y_max as f64,
        );
        self.clips.push((false, self.here() * r.to_path(0.1)));
    }

    fn pop_clip(&mut self) {
        self.clips.pop();
    }

    fn fill(&mut self, brush: Brush<'_>) {
        // the innermost glyph; failing that, the clip box; failing that, everywhere (a fill a composite masks, say)
        let path = (self.clips.iter().rev().find(|c| c.0))
            .or(self.clips.last())
            .map_or_else(|| self.canvas.clone(), |c| c.1.clone());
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
        if let Some((_, pieces)) = self.frames.last_mut() {
            pieces.push(Piece::Fill(Layer { path, fill }));
        }
    }

    // skrifa reads a composite as a source-over layer holding the backdrop and then a layer in the composite's mode
    // holding the source (traversal.rs)
    fn push_layer(&mut self, mode: CompositeMode) {
        self.frames.push((mode, vec![]));
    }

    fn pop_layer(&mut self) {
        if self.frames.len() < 2 {
            return;
        }
        let (mode, mut pieces) = self
            .frames
            .pop()
            .unwrap_or((CompositeMode::SrcOver, vec![]));
        let piece = match (mode, pieces.last()) {
            (CompositeMode::SrcOver, Some(Piece::Source(..))) => {
                let Some(Piece::Source(mode, source)) = pieces.pop() else {
                    return;
                };
                Piece::Composite {
                    backdrop: pieces,
                    mode,
                    source,
                }
            }
            (CompositeMode::SrcOver, _) => {
                if let Some((_, parent)) = self.frames.last_mut() {
                    parent.extend(pieces);
                }
                return;
            }
            (mode, _) => Piece::Source(mode, pieces),
        };
        if let Some((_, parent)) = self.frames.last_mut() {
            parent.push(piece);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Noto Color Emoji (OFL) cut down to 😀 🎉 ❤ 🇩🇪 ⚠ (fixture/fonts/README.md).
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
        assert!(g.layers().count() > 3, "{}", g.layers().count());
        // the face: its layers lie in the em square above the baseline, y down
        for l in g.layers() {
            let b = kurbo::Shape::bounding_box(&l.path);
            assert!(
                b.x0 > -10.0 && b.x1 < 140.0 && b.y0 > -110.0 && b.y1 < 30.0,
                "{b:?}"
            );
        }
        assert!(g.layers().any(|l| matches!(l.fill, Fill::Gradient(_))));
        // twice the size, twice as far
        let big = colour_glyph(EMOJI, 0, glyph('😀'), 200.0, &[]).unwrap();
        let (a, b) = (
            kurbo::Shape::bounding_box(&g.layers().next().unwrap().path),
            kurbo::Shape::bounding_box(&big.layers().next().unwrap().path),
        );
        assert!((b.width() - 2.0 * a.width()).abs() < 1e-6);
    }

    #[test]
    fn a_plain_glyph_is_not_a_colour_glyph() {
        let font = FontRef::new(EMOJI).unwrap();
        let space = font.charmap().map(' ').map(|g| g.to_u32());
        assert!(space.is_none_or(|g| colour_glyph(EMOJI, 0, g, 16.0, &[]).is_none()));
    }

    /// The glyph a string shapes to: a flag is a ligature of two regional indicators.
    fn ligature(text: &str) -> u32 {
        let mut cx = parley::FontContext::new();
        let mut layouts = parley::LayoutContext::<()>::new();
        let family = cx.collection.register_fonts(
            parley::fontique::Blob::new(std::sync::Arc::new(EMOJI.to_vec())),
            None,
        );
        let name = cx.collection.family_name(family[0].0).unwrap().to_owned();
        let mut b = layouts.ranged_builder(&mut cx, text, 1.0, true);
        b.push_default(parley::StyleProperty::FontFamily(
            parley::FontFamily::Source(format!("'{name}'").into()),
        ));
        let mut layout = b.build(text);
        layout.break_all_lines(None);
        let line = layout.lines().next().unwrap();
        let parley::PositionedLayoutItem::GlyphRun(run) = line.items().next().unwrap() else {
            panic!("no glyphs");
        };
        let glyphs: Vec<u32> = run.glyphs().map(|g| g.id).collect();
        assert_eq!(glyphs.len(), 1, "{text} shapes to {glyphs:?}");
        glyphs[0]
    }

    #[test]
    fn a_soft_light_over_flat_colours_is_folded_into_them() {
        let g = colour_glyph(EMOJI, 0, ligature("🇩🇪"), 100.0, &[]).expect("a colour glyph");
        assert!(g.approximated.is_empty(), "{:?}", g.approximated);
        assert!(g.steps.iter().all(|s| matches!(s, Step::Fill(_))));
        // the stripes: black, red and gold under the wave, each now a gradient that bends their colour
        let ramps: Vec<_> = g
            .layers()
            .filter_map(|l| match &l.fill {
                Fill::Gradient(r) => Some(r),
                _ => None,
            })
            .collect();
        assert!(ramps.len() >= 3, "{}", ramps.len());
        // black stays black under soft light; the red and the gold light and darken along the wave
        let bent = ramps
            .iter()
            .filter(|r| {
                let (lo, hi) = r
                    .stops
                    .iter()
                    .fold((f32::MAX, f32::MIN), |(lo, hi), (_, c)| {
                        let l = c[0] + c[1] + c[2];
                        (lo.min(l), hi.max(l))
                    });
                hi - lo > 0.02
            })
            .count();
        assert!(bent >= 2, "{bent}");
    }

    #[test]
    fn a_layer_shown_only_where_another_is_is_masked_by_it() {
        let g = colour_glyph(EMOJI, 0, glyph('⚠'), 100.0, &[]).expect("a colour glyph");
        assert!(g.approximated.is_empty(), "{:?}", g.approximated);
        let (mut depth, mut masks) = (0i32, 0);
        for s in &g.steps {
            match s {
                Step::Push { mask, .. } => {
                    depth += 1;
                    masks += usize::from(*mask == Some(MaskMode::Alpha));
                }
                Step::Pop => depth -= 1,
                _ => {}
            }
            assert!(depth >= 0);
        }
        assert_eq!(depth, 0);
        assert!(masks > 0);
        assert_eq!(
            masks,
            g.steps
                .iter()
                .filter(|s| matches!(s, Step::MaskEnd))
                .count()
        );
    }
}
