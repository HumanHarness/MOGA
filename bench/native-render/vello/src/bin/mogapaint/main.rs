// Paints MOGA display lists (bench/native-render/moga/display-list.ts: one JSON frame per line on stdin) with Vello on
// the GPU. Writes each frame as <out>/f<frame>.ppm (or raw RGBA on stdout with --raw) and prints timing on stderr.
//   node display-list.ts <project> <composition> 0 359 | mogapaint <out dir> [--raw] [--matte #rrggbb] [--fonts <dir>]
// Text needs the stage's faces unpacked first: python3 moga/fonts.py /tmp/moga-fonts (the default --fonts).
use parley::fontique::{
    Blob, Collection, CollectionOptions, FontInfoOverride, FontWeight, SourceCache, UnicodeRangeSet,
};
use parley::{
    Alignment, AlignmentOptions, FontContext, FontFamily, FontFamilyName, FontFeatures, InlineBox,
    Layout, LayoutContext, LineHeight, PositionedLayoutItem, StyleProperty, TextWrapMode,
};
use serde_json::Value;
use std::borrow::Cow;
use std::io::{BufRead, Write};
use std::sync::Arc;
use std::time::Instant;
use vello::kurbo::{
    Affine, BezPath, Cap, Join, ParamCurve, ParamCurveArclen, PathSeg, Rect, RoundedRect,
    RoundedRectRadii, Stroke,
};
use vello::peniko::{
    Color, Fill, Mix,
    color::{AlphaColor, Srgb, parse_color},
};
use vello::wgpu;
use vello::{AaConfig, RenderParams, Renderer, RendererOptions, Scene};
mod fx;
mod media;
/// The margin, px, a filtered layer is drawn with round the frame.
const PAD: u32 = 128;
use fx::{Cube, Fx, Grade, Step, parse_cube};

fn color(s: &str, alpha: f64) -> Option<Color> {
    let c: AlphaColor<Srgb> = parse_color(s).ok()?.to_alpha_color();
    Some(c.multiply_alpha(alpha as f32))
}
/// An op's group matrix (CSS matrix(a, b, c, d, e, f) order, as kurbo's), identity when it has none.
fn mat(v: &Value) -> Affine {
    v.get("m")
        .and_then(Value::as_array)
        .map(|m| {
            let a: Vec<f64> = m.iter().map(|x| x.as_f64().unwrap_or(0.0)).collect();
            Affine::new([a[0], a[1], a[2], a[3], a[4], a[5]])
        })
        .unwrap_or(Affine::IDENTITY)
}
/// A clip shape of a push, in its own matrix or the push's.
fn clip_shape(scene: &mut Scene, c: &Value, m: Affine) {
    let m = if c.get("m").is_some() { mat(c) } else { m };
    if let Some(r) = c.get("rect").and_then(Value::as_array) {
        let r: Vec<f64> = r.iter().map(|x| x.as_f64().unwrap()).collect();
        scene.push_clip_layer(
            Fill::NonZero,
            m,
            &RoundedRect::new(r[0], r[1], r[2], r[3], num(c, "r", 0.0)),
        );
    } else if let Some(r) = c.get("circle").and_then(Value::as_array) {
        let r: Vec<f64> = r.iter().map(|x| x.as_f64().unwrap()).collect();
        scene.push_clip_layer(
            Fill::NonZero,
            m,
            &vello::kurbo::Circle::new((r[0], r[1]), r[2]),
        );
    } else if let Some(p) = c.get("poly").and_then(Value::as_array) {
        let mut b = BezPath::new();
        for (i, q) in p.iter().enumerate() {
            let pt = (q[0].as_f64().unwrap(), q[1].as_f64().unwrap());
            if i == 0 { b.move_to(pt) } else { b.line_to(pt) }
        }
        b.close_path();
        scene.push_clip_layer(Fill::NonZero, m, &b);
    }
}
fn num(v: &Value, k: &str, d: f64) -> f64 {
    v.get(k).and_then(Value::as_f64).unwrap_or(d)
}
fn txt<'a>(v: &'a Value, k: &str) -> Option<&'a str> {
    v.get(k).and_then(Value::as_str)
}

/// A shape's stroke as the stage styles its path: round caps and joins.
fn svg_stroke(w: f64) -> Stroke {
    Stroke::new(w).with_caps(Cap::Round).with_join(Join::Round)
}

/// The stage's faces (fonts.py's manifest), each under its CSS family with its unicode-range, so a character finds its
/// face as Chrome's @font-face fallback finds it.
fn fonts(dir: &str) -> FontContext {
    let mut collection = Collection::new(CollectionOptions {
        shared: false,
        system_fonts: false,
    });
    let manifest: Value = serde_json::from_slice(
        &std::fs::read(format!("{dir}/manifest.json"))
            .expect("fonts: run moga/fonts.py <dir> first"),
    )
    .unwrap();
    for f in manifest.as_array().unwrap() {
        let data = std::fs::read(format!("{dir}/{}", txt(f, "file").unwrap())).unwrap();
        let ranges = UnicodeRangeSet::new(
            f["ranges"]
                .as_array()
                .unwrap()
                .iter()
                .map(|r| r[0].as_u64().unwrap() as u32..=r[1].as_u64().unwrap() as u32),
        );
        let w = f["weight"].as_array().unwrap();
        collection.register_fonts(
            Blob::new(Arc::new(data)),
            Some(FontInfoOverride {
                family_name: txt(f, "family"),
                weight: if w.len() == 1 {
                    Some(FontWeight::new(w[0].as_f64().unwrap() as f32))
                } else {
                    None
                },
                unicode_range: Some(&ranges),
                ..Default::default()
            }),
        );
    }
    FontContext {
        collection,
        source_cache: SourceCache::default(),
    }
}

struct Text {
    media: media::Media,
    fcx: FontContext,
    lcx: LayoutContext<u32>,
    layout: Layout<u32>,
    shapes: std::collections::HashMap<String, Vec<(f64, f64)>>,
}

/// A path op's outline: its SVG `d`, or a `morph` between two point tables a frame defined (`defs`), placed in its
/// w × h box as m3e-shape's pointsPath places it (turned about the centre; "ends" stretches only the middle).
fn path_of(op: &Value, shapes: &std::collections::HashMap<String, Vec<(f64, f64)>>) -> BezPath {
    let Some(m) = op.get("morph") else {
        return BezPath::from_svg(txt(op, "d").unwrap_or("")).unwrap_or_default();
    };
    let (Some(a), Some(b)) = (
        txt(m, "from").and_then(|k| shapes.get(k)),
        txt(m, "to").and_then(|k| shapes.get(k)),
    ) else {
        return BezPath::new();
    };
    let (k, w, h) = (num(m, "k", 0.0), num(op, "w", 0.0), num(op, "h", 0.0));
    let (sin, cos) = num(m, "rotation", 0.0).to_radians().sin_cos();
    let r = w.min(h) / 2.0;
    let ends = txt(m, "stretch") == Some("ends") && w != h;
    let (gx, gy) = if ends {
        ((w / 2.0 - r).max(0.0), (h / 2.0 - r).max(0.0))
    } else {
        (0.0, 0.0)
    };
    let side = |v: f64| (v / 0.02).clamp(-1.0, 1.0);
    let mut p = BezPath::new();
    for (i, (pa, pb)) in a.iter().zip(b).enumerate() {
        let (x, y) = (pa.0 + (pb.0 - pa.0) * k, pa.1 + (pb.1 - pa.1) * k);
        let (tx, ty) = (x * cos - y * sin, x * sin + y * cos);
        let q = if ends {
            (
                tx * r + side(tx) * gx + w / 2.0,
                ty * r + side(ty) * gy + h / 2.0,
            )
        } else {
            (tx * (w / 2.0) + w / 2.0, ty * (h / 2.0) + h / 2.0)
        };
        // the SVG path rounds to 1/100 px
        let q = ((q.0 * 100.0).round() / 100.0, (q.1 * 100.0).round() / 100.0);
        if i == 0 { p.move_to(q) } else { p.line_to(q) }
    }
    p.close_path();
    p
}

/// A text layer as the stage lays it out: a box centred on (x, y), as wide as its text (or w), lines 1.15em apart,
/// each span of its line drawn with its own opacity, and a split unit moved and scaled about its own centre.
fn paint_text(scene: &mut Scene, op: &Value, tx: &mut Text) -> Rect {
    let fs = num(op, "fontSize", 16.0) as f32;
    let spans = op["spans"].as_array().unwrap();
    let mut text = String::new();
    let mut ranges = Vec::new();
    // white-space: nowrap and normal collapse a run of spaces into one and drop it at the line's start and end
    let mut space = true;
    for s in spans {
        let a = text.len();
        if s.get("caret").is_some() {
            text.push('\u{FFFC}');
            space = false;
        }
        for c in txt(s, "t").unwrap_or("").chars() {
            if matches!(c, ' ' | '\t' | '\n' | '\r') {
                if !space {
                    text.push(' ');
                }
                space = true;
            } else {
                text.push(c);
                space = false;
            }
        }
        ranges.push(a..text.len());
    }
    if text.ends_with(' ') {
        text.pop();
        let end = text.len();
        for r in ranges.iter_mut() {
            r.start = r.start.min(end);
            r.end = r.end.min(end);
        }
    }
    let fam: Vec<FontFamilyName> = op["family"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| FontFamilyName::Named(Cow::Owned(f.as_str().unwrap().to_string())))
        .collect();
    let mut b = tx.lcx.ranged_builder(&mut tx.fcx, &text, 1.0, false);
    b.push_default(StyleProperty::FontFamily(FontFamily::List(Cow::Owned(fam))));
    b.push_default(StyleProperty::FontSize(fs));
    b.push_default(StyleProperty::FontWeight(FontWeight::new(
        num(op, "fontWeight", 700.0) as f32,
    )));
    b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(
        num(op, "lineHeight", 1.15) as f32,
    )));
    b.push_default(StyleProperty::LetterSpacing(
        num(op, "letterSpacing", -0.01) as f32 * fs,
    ));
    let wrap = op.get("wrap").and_then(Value::as_bool).unwrap_or(false);
    b.push_default(StyleProperty::TextWrapMode(if wrap {
        TextWrapMode::Wrap
    } else {
        TextWrapMode::NoWrap
    }));
    for (i, (s, r)) in spans.iter().zip(&ranges).enumerate() {
        b.push(StyleProperty::Brush(i as u32), r.clone());
        // a unit is an inline block, shaped on its own: no kerning or ligature reaches across it
        if s.get("unit").is_some() && txt(s, "t").map(|t| t.chars().count() == 1).unwrap_or(false) {
            b.push(
                StyleProperty::FontFeatures(FontFeatures::Source(Cow::Borrowed(
                    "\"kern\" 0, \"liga\" 0, \"clig\" 0, \"calt\" 0",
                ))),
                r.clone(),
            );
        }
        if let Some(wt) = s.get("wt").and_then(Value::as_f64) {
            b.push(
                StyleProperty::FontWeight(FontWeight::new(wt as f32)),
                r.clone(),
            );
        }
        if s.get("caret").is_some() {
            // .caret: an inline block 0.07em wide and 1em tall after a 0.04em margin, its bottom 0.12em under the baseline
            b.push_inline_box(InlineBox {
                id: i as u64,
                index: r.start,
                width: 0.11 * fs,
                height: fs,
                baseline: Some(0.88 * fs),
                vertical_align: Default::default(),
            });
        }
    }
    b.build_into(&mut tx.layout, &text);
    let w = num(op, "w", 0.0) as f32;
    tx.layout.set_alignment(
        match txt(op, "align").unwrap_or("center") {
            "left" | "start" => Alignment::Left,
            "right" | "end" => Alignment::Right,
            _ => Alignment::Center,
        },
        AlignmentOptions::default(),
    );
    tx.layout
        .break_all_lines(if w > 0.0 { Some(w) } else { None });
    let bw = if w > 0.0 {
        w as f64
    } else {
        tx.layout.full_width() as f64
    };
    let bh = tx.layout.height() as f64;
    let (o, sc) = (num(op, "opacity", 1.0), num(op, "scale", 1.0));
    let tr = mat(op)
        * Affine::translate((num(op, "x", 0.0), num(op, "y", 0.0)))
        * Affine::rotate(num(op, "rotate", 0.0).to_radians())
        * Affine::scale(sc)
        * Affine::translate((-bw / 2.0, -bh / 2.0));
    // a box only moved (no turn, no scale): Chrome paints it on a whole-pixel row (its x keeps its fraction)
    let tr = if {
        let c = tr.as_coeffs();
        c[0] == 1.0 && c[1] == 0.0 && c[2] == 0.0 && c[3] == 1.0
    } {
        let c = tr.as_coeffs();
        Affine::translate((0.0, c[5].round() - c[5])) * tr
    } else {
        tr
    };
    let color = txt(op, "color")
        .and_then(|c| color(c, 1.0))
        .unwrap_or(Color::BLACK);
    // a unit's box: its glyphs' extent along the line, the line's height
    let mut units: Vec<Option<(f32, f32, f32, f32)>> = vec![None; spans.len()];
    for line in tx.layout.lines() {
        let m = line.metrics();
        for item in line.items() {
            if let PositionedLayoutItem::GlyphRun(g) = item {
                let i = g.style().brush as usize;
                let (x0, x1) = (g.offset(), g.offset() + g.advance());
                let u = units[i].get_or_insert((x0, x1, m.block_min_coord, m.block_max_coord));
                u.0 = u.0.min(x0);
                u.1 = u.1.max(x1);
            }
        }
    }
    for line in tx.layout.lines() {
        for item in line.items() {
            match item {
                PositionedLayoutItem::GlyphRun(g) => {
                    let i = g.style().brush as usize;
                    let s = &spans[i];
                    if s.get("hide").is_some() {
                        continue;
                    }
                    let a = o * num(s, "o", 1.0);
                    if a <= 0.001 {
                        continue;
                    }
                    let mut t = tr;
                    if s.get("unit").is_some() {
                        let (x0, x1, y0, y1) = units[i].unwrap();
                        let (cx, cy) = (((x0 + x1) / 2.0) as f64, ((y0 + y1) / 2.0) as f64);
                        t = t
                            * Affine::translate((cx, cy + num(s, "dy", 0.0)))
                            * Affine::scale(num(s, "sc", 1.0))
                            * Affine::translate((-cx, -cy));
                    }
                    let run = g.run();
                    let syn = run.synthesis();
                    let coords: Vec<i16> = run
                        .normalized_coords()
                        .iter()
                        .map(|c| c.to_bits())
                        .collect();
                    // Chrome snaps an upright line's baseline to a whole pixel (glyphs keep their subpixel x)
                    if t.as_coeffs()[1] == 0.0 && t.as_coeffs()[2] == 0.0 && t.as_coeffs()[3] == 1.0
                    {
                        let y = t.as_coeffs()[5] + g.baseline() as f64;
                        t = Affine::translate((0.0, y.round() - y)) * t;
                    }
                    let mut d = scene
                        .draw_glyphs(run.font())
                        .font_size(run.font_size())
                        .transform(t)
                        .normalized_coords(&coords)
                        .brush(color.multiply_alpha(a as f32));
                    if syn.embolden() {
                        // Skia's fake bold: the outline grows by size × (1/24 at 9px … 1/32 from 36px), half each side
                        let k = ((run.font_size() as f64 - 9.0) / 27.0).clamp(0.0, 1.0);
                        let e = run.font_size() as f64
                            * (1.0 / 24.0 + (1.0 / 32.0 - 1.0 / 24.0) * k)
                            / 2.0;
                        d = d.font_embolden(vello::FontEmbolden::new(
                            vello::kurbo::Diagonal2::new(e, e),
                        ));
                    }
                    if let Some(sk) = syn.skew() {
                        d = d.glyph_transform(Some(Affine::skew(
                            (sk as f64).to_radians().tan(),
                            0.0,
                        )));
                    }
                    d.draw(
                        Fill::NonZero,
                        g.positioned_glyphs().map(|p| vello::Glyph {
                            id: p.id,
                            x: p.x,
                            y: p.y,
                        }),
                    );
                }
                PositionedLayoutItem::InlineBox(ib) => {
                    let a = o * num(&spans[ib.id as usize], "o", 1.0);
                    if a > 0.001 {
                        let r = Rect::new(
                            (ib.x + 0.04 * fs) as f64,
                            ib.y as f64,
                            (ib.x + 0.11 * fs) as f64,
                            (ib.y + fs) as f64,
                        );
                        scene.fill(Fill::NonZero, tr, color.multiply_alpha(a as f32), None, &r);
                    }
                }
            }
        }
    }
    // what it covers: its box, with room for glyphs reaching past their line (a split unit moved or scaled further)
    tr.transform_rect_bbox(Rect::new(0.0, 0.0, bw, bh).inflate(fs as f64 * 0.5, fs as f64 * 0.5))
}

/// The part of a path from `a` to `b` of its length (0–1), as pathLength 1 with a dash array draws it.
fn trim(p: &BezPath, a: f64, b: f64) -> BezPath {
    let segs: Vec<PathSeg> = p.segments().collect();
    let lens: Vec<f64> = segs.iter().map(|s| s.arclen(1e-3)).collect();
    let total: f64 = lens.iter().sum();
    let (a, b) = (a * total, b * total);
    let mut out = BezPath::new();
    let mut at = 0.0;
    let mut open = false;
    for (s, l) in segs.iter().zip(&lens) {
        let (s0, s1) = (at, at + l);
        at = s1;
        if s1 <= a || s0 >= b || *l <= 0.0 {
            open = false;
            continue;
        }
        let t0 = if a > s0 {
            s.inv_arclen(a - s0, 1e-3)
        } else {
            0.0
        };
        let t1 = if b < s1 {
            s.inv_arclen(b - s0, 1e-3)
        } else {
            1.0
        };
        let sub = s.subsegment(t0..t1);
        if !open {
            out.move_to(sub.start());
            open = true;
        }
        match sub {
            PathSeg::Line(l) => out.line_to(l.p1),
            PathSeg::Quad(q) => out.quad_to(q.p1, q.p2),
            PathSeg::Cubic(c) => out.curve_to(c.p1, c.p2, c.p3),
        }
    }
    out
}

/// An adjustment element's grade as the display list writes it: {wb, exposure (2^stops), contrast (1 + c),
/// saturation, curve (256 samples), lut (a .cube file), lutMix, mix}.
fn grade(v: &Value) -> Option<Grade> {
    thread_local! {
        static CUBES: std::cell::RefCell<std::collections::HashMap<String, Option<Arc<Cube>>>> = Default::default();
    }
    let f = |k: &str, d: f64| v.get(k).and_then(Value::as_f64).unwrap_or(d) as f32;
    let floats = |k: &str| -> Vec<f32> {
        v.get(k)
            .and_then(Value::as_array)
            .map(|a| a.iter().map(|x| x.as_f64().unwrap_or(0.0) as f32).collect())
            .unwrap_or_default()
    };
    let wb = floats("wb");
    let mut curve = floats("curve");
    if curve.len() != 256 {
        curve = (0..256).map(|i| i as f32 / 255.0).collect();
    }
    let lut = txt(v, "lut").and_then(|path| {
        CUBES.with(|c| {
            c.borrow_mut()
                .entry(path.to_string())
                .or_insert_with(|| {
                    let cube = std::fs::read_to_string(path)
                        .ok()
                        .and_then(|t| parse_cube(&t));
                    if cube.is_none() {
                        eprintln!("{{\"warn\":\"LUT {path} could not be read\"}}");
                    }
                    cube.map(Arc::new)
                })
                .clone()
        })
    });
    Some(Grade {
        wb: [
            wb.first().copied().unwrap_or(1.0),
            wb.get(1).copied().unwrap_or(1.0),
            wb.get(2).copied().unwrap_or(1.0),
        ],
        exposure: f("exposure", 1.0),
        contrast: f("contrast", 1.0),
        saturation: f("saturation", 1.0),
        curve,
        lut,
        lut_mix: f("lutMix", 1.0),
        mix: f("mix", 1.0),
    })
}

/// A filter step as the display list writes it: ["gauss", sx, sy], ["streak", dx, dy, taps], ["warp", 9 numbers of the
/// inverse homography], ["color", contrast, brightness].
fn steps(v: &Value) -> Vec<Step> {
    v.as_array()
        .map(|a| {
            a.iter()
                .filter_map(|s| {
                    let s = s.as_array()?;
                    let n = |i: usize| s.get(i).and_then(Value::as_f64).unwrap_or(0.0) as f32;
                    Some(match s[0].as_str()? {
                        "gauss" => Step::Gauss(n(1), n(2)),
                        "streak" => Step::Streak(n(1), n(2), n(3).max(1.0) as u32),
                        "warp" => Step::Warp(std::array::from_fn(|i| n(i + 1))),
                        "color" => Step::Color(n(1), n(2)),
                        "grade" => Step::Grade(Box::new(grade(s.get(1)?)?)),
                        _ => return None,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Paints a frame's ops. A push with filter steps starts a scene of its own; at its pop that scene is drawn on a layer,
/// filtered by `layer`, and the result drawn into the scene under it as an image, inside its clips and alpha.
/// How far a filter spreads what it is given, px.
fn reach(st: &[Step]) -> f64 {
    st.iter()
        .map(|s| match *s {
            Step::Gauss(x, y) => 3.0 * x.max(y) as f64,
            Step::Streak(x, y, _) => (x.hypot(y) / 2.0) as f64,
            Step::Warp(_) => 1e9,
            Step::Color(..) | Step::Grade(_) => 0.0,
        })
        .sum()
}

fn paint(
    scenes: &mut Vec<Scene>,
    frame: &Value,
    w: f64,
    h: f64,
    tx: &mut Text,
    layer: &mut dyn FnMut(
        Scene,
        Vec<Step>,
        Rect,
        usize,
    ) -> (vello::peniko::ImageData, Rect, (u32, u32)),
) -> usize {
    let mut n = 0;
    // what each open scene has drawn over, so a filtered layer is only as big as its content and the filter's reach
    let mut bounds: Vec<Rect> = vec![Rect::ZERO; scenes.len()];
    let all = Rect::new(-(PAD as f64), -(PAD as f64), w + PAD as f64, h + PAD as f64);
    let grow = |bounds: &mut Vec<Rect>, r: Rect| {
        let b = bounds.last_mut().unwrap();
        *b = if b.area() == 0.0 { r } else { b.union(r) };
    };
    // each open push: how many layers it pushed, its wipe mask (from x, to x, matrix), its filter and alpha
    let mut stack: Vec<(
        usize,
        Option<(f64, f64, Affine)>,
        Option<(Vec<Step>, f32, usize)>,
    )> = Vec::new();
    // point tables a frame brings for the frames after it too
    if let Some(d) = frame.get("defs").and_then(Value::as_object) {
        for (k, v) in d {
            let xs: Vec<f64> = v
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_f64)
                .collect();
            tx.shapes
                .insert(k.clone(), xs.chunks(2).map(|c| (c[0], c[1])).collect());
        }
    }
    for op in frame["ops"].as_array().unwrap() {
        n += 1;
        let k = txt(op, "k").unwrap();
        if k == "push" {
            let scene = scenes.last_mut().unwrap();
            let m = mat(op);
            let all = op["clips"].as_array().cloned().unwrap_or_default();
            let fxs = op.get("fx").map(steps).filter(|s| !s.is_empty());
            // a filtered group's own frame (overflow: hidden) clips what it filters; its clip-path clips the result
            let (inner, clips): (Vec<Value>, Vec<Value>) = all.into_iter().partition(|c| {
                fxs.is_some() && c.get("inner").and_then(Value::as_bool).unwrap_or(false)
            });
            for c in &clips {
                clip_shape(scene, c, m);
            }
            let alpha = num(op, "alpha", 1.0) as f32;
            let mask = op
                .get("mask")
                .and_then(Value::as_array)
                .map(|a| (a[0].as_f64().unwrap(), a[1].as_f64().unwrap(), m));
            let fx = fxs;
            // a group layer when it fades or is masked: CSS opacity and mask-image composite the group as one
            let own = (alpha < 1.0 && fx.is_none()) || mask.is_some();
            if own {
                scene.push_layer(
                    Fill::NonZero,
                    Mix::Normal,
                    alpha,
                    Affine::IDENTITY,
                    &Rect::new(0.0, 0.0, w, h),
                );
            }
            let fx = fx.map(|f| (f, if mask.is_some() { 1.0 } else { alpha }, inner.len()));
            if fx.is_some() {
                let mut sub = Scene::new();
                for c in &inner {
                    clip_shape(&mut sub, c, m);
                }
                scenes.push(sub);
                bounds.push(Rect::ZERO);
            }
            stack.push((clips.len() + own as usize, mask, fx));
            continue;
        }
        if k == "pop" {
            let (k, mask, fx) = stack.pop().unwrap_or((0, None, None));
            if let Some((st, alpha, inner)) = fx {
                let mut sub = scenes.pop().unwrap();
                for _ in 0..inner {
                    sub.pop_layer();
                }
                let b = bounds.pop().unwrap();
                let r = b.inflate(reach(&st), reach(&st)).intersect(all).expand();
                if r.width() >= 1.0 && r.height() >= 1.0 {
                    // a warp is written in frame px: on the layer's texture both ends are moved by its corner
                    let (ox, oy) = (r.x0 as f32, r.y0 as f32);
                    let st: Vec<Step> = st
                        .into_iter()
                        .map(|s| match s {
                            Step::Warp(h) => {
                                // T(-o) · H · T(o)
                                let mut g = h;
                                g[2] = h[0] * ox + h[1] * oy + h[2];
                                g[5] = h[3] * ox + h[4] * oy + h[5];
                                g[8] = h[6] * ox + h[7] * oy + h[8];
                                for j in 0..3 {
                                    g[j] -= ox * g[6 + j];
                                    g[3 + j] -= oy * g[6 + j];
                                }
                                Step::Warp(g)
                            }
                            s => s,
                        })
                        .collect();
                    let depth = scenes.len();
                    let (img, at, k) = layer(sub, st, r, depth);
                    grow(&mut bounds, at);
                    let scene = scenes.last_mut().unwrap();
                    if alpha < 1.0 {
                        scene.push_layer(
                            Fill::NonZero,
                            Mix::Normal,
                            alpha,
                            Affine::IDENTITY,
                            &Rect::new(0.0, 0.0, w, h),
                        );
                    }
                    // a blur's result may come smaller than its layer: drawn back up here, bilinearly
                    scene.draw_image(
                        &img,
                        Affine::translate((at.x0, at.y0))
                            * Affine::scale_non_uniform(k.0 as f64, k.1 as f64),
                    );
                    if alpha < 1.0 {
                        scene.pop_layer();
                    }
                }
            }
            let scene = scenes.last_mut().unwrap();
            if let Some((x0, x1, m)) = mask {
                // mask-image: linear-gradient(90deg, #000 x0, transparent x1): opaque left of x0, clear right of x1
                scene.push_luminance_mask_layer(
                    Fill::NonZero,
                    1.0,
                    Affine::IDENTITY,
                    &Rect::new(0.0, 0.0, w, h),
                );
                let g = vello::peniko::Gradient::new_linear((x0, 0.0), (x1, 0.0))
                    .with_stops([Color::WHITE, Color::BLACK]);
                scene.fill(
                    Fill::NonZero,
                    m,
                    &g,
                    None,
                    &Rect::new(-w * 4.0, -h * 4.0, w * 5.0, h * 5.0),
                );
                scene.pop_layer();
            }
            for _ in 0..k {
                scene.pop_layer();
            }
            continue;
        }
        let scene = scenes.last_mut().unwrap();
        match k {
            "text" => {
                let clip = op.get("clip").filter(|c| c.is_object());
                if let Some(c) = clip {
                    let (cx, cy, cw, ch) = (
                        num(c, "x", 0.0),
                        num(c, "y", 0.0),
                        num(c, "w", 0.0),
                        num(c, "h", 0.0),
                    );
                    scene.push_clip_layer(
                        Fill::NonZero,
                        mat(op),
                        &RoundedRect::new(
                            cx - cw / 2.0,
                            cy - ch / 2.0,
                            cx + cw / 2.0,
                            cy + ch / 2.0,
                            num(c, "r", 0.0),
                        ),
                    );
                }
                let r = paint_text(scene, op, tx);
                grow(&mut bounds, r);
                if clip.is_some() {
                    scene.pop_layer();
                }
            }
            // a ground fills its group's frame (the clips round it), however far it reaches past the output
            "fill" => {
                grow(&mut bounds, all);
                if let Some(c) = color(txt(op, "color").unwrap(), 1.0) {
                    scene.fill(
                        Fill::NonZero,
                        Affine::IDENTITY,
                        c,
                        None,
                        &Rect::new(-w * 4.0, -h * 4.0, w * 5.0, h * 5.0),
                    );
                }
            }
            "image" => {
                // a picture or a clip's frame, filling its w × h box as object-fit takes it (cover by default), its
                // corners rounded, inside a world-space clip when it has one
                let (bw, bh) = (num(op, "w", 0.0), num(op, "h", 0.0));
                let o = num(op, "opacity", 1.0);
                let tr = mat(op)
                    * Affine::translate((num(op, "x", 0.0), num(op, "y", 0.0)))
                    * Affine::rotate(num(op, "rotate", 0.0).to_radians())
                    * Affine::scale(num(op, "scale", 1.0));
                let rect = Rect::new(-bw / 2.0, -bh / 2.0, bw / 2.0, bh / 2.0);
                grow(&mut bounds, tr.transform_rect_bbox(rect));
                let src = txt(op, "src").unwrap_or("");
                let fit = txt(op, "fit").unwrap_or("cover");
                let px = tr.as_coeffs();
                let ks = (px[0] * px[3] - px[1] * px[2]).abs().sqrt();
                // object-fit: the picture's scale in the box, by axis
                let scale = |(iw, ih): (f64, f64)| match fit {
                    "fill" => (bw / iw, bh / ih),
                    "contain" => {
                        let k = (bw / iw).min(bh / ih);
                        (k, k)
                    }
                    _ => {
                        let k = (bw / iw).max(bh / ih);
                        (k, k)
                    }
                };
                // the size it shows at on the output, to resample it to
                let want = |(iw, ih): (u32, u32)| {
                    let (kx, ky) = scale((iw as f64, ih as f64));
                    (iw as f64 * kx * ks, ih as f64 * ky * ks)
                };
                let img = match op.get("frame").and_then(Value::as_i64) {
                    Some(n) => tx.media.frame(src, num(op, "fps", 30.0), n, want),
                    None => tx.media.picture(src, want),
                };
                let Some(img) = img else { continue };
                let (iw, ih) = (img.width as f64, img.height as f64);
                let (kx, ky) = scale((iw, ih));
                let mut pushed = 0;
                if let Some(c) = op.get("clip").filter(|c| c.is_object()) {
                    let (cx, cy, cw, ch) = (
                        num(c, "x", 0.0),
                        num(c, "y", 0.0),
                        num(c, "w", 0.0),
                        num(c, "h", 0.0),
                    );
                    scene.push_clip_layer(
                        Fill::NonZero,
                        mat(op),
                        &RoundedRect::new(
                            cx - cw / 2.0,
                            cy - ch / 2.0,
                            cx + cw / 2.0,
                            cy + ch / 2.0,
                            num(c, "r", 0.0),
                        ),
                    );
                    pushed += 1;
                }
                let r = num(op, "radius", 0.0).min(bw / 2.0).min(bh / 2.0).max(0.0);
                scene.push_layer(
                    Fill::NonZero,
                    Mix::Normal,
                    o as f32,
                    tr,
                    &RoundedRect::from_rect(rect, r),
                );
                pushed += 1;
                scene.draw_image(
                    &img,
                    tr * Affine::translate((-iw * kx / 2.0, -ih * ky / 2.0))
                        * Affine::scale_non_uniform(kx, ky),
                );
                for _ in 0..pushed {
                    scene.pop_layer();
                }
            }
            k @ ("box" | "path") => {
                let (bw, bh) = (num(op, "w", 0.0), num(op, "h", 0.0));
                let (o, s) = (num(op, "opacity", 1.0), num(op, "scale", 1.0));
                // CSS: translate(x, y) translate(-50%, -50%) rotate scale, about the box's centre
                let tr = mat(op)
                    * Affine::translate((num(op, "x", 0.0), num(op, "y", 0.0)))
                    * Affine::rotate(num(op, "rotate", 0.0).to_radians())
                    * Affine::scale(s);
                let fill = txt(op, "fill");
                let stroke = txt(op, "stroke");
                let sw = num(op, "strokeWidth", 2.0);
                // one alpha for the whole element when two parts overlap, as CSS opacity does
                let group = o < 1.0 && fill.is_some() && stroke.is_some();
                let a = if group { 1.0 } else { o };
                // clip: a world-space rounded box the element shows only inside
                let clip = op.get("clip").filter(|c| c.is_object());
                if let Some(c) = clip {
                    let (cx, cy, cw, ch) = (
                        num(c, "x", 0.0),
                        num(c, "y", 0.0),
                        num(c, "w", 0.0),
                        num(c, "h", 0.0),
                    );
                    scene.push_clip_layer(
                        Fill::NonZero,
                        mat(op),
                        &RoundedRect::new(
                            cx - cw / 2.0,
                            cy - ch / 2.0,
                            cx + cw / 2.0,
                            cy + ch / 2.0,
                            num(c, "r", 0.0),
                        ),
                    );
                }
                // what it covers: its box and stroke, and a shadow's spread below it
                let shadow = op.get("shadow").and_then(Value::as_bool).unwrap_or(false);
                let pad = sw + if shadow { 160.0 } else { 0.0 };
                let shape = if k == "path" {
                    Some(path_of(op, &tx.shapes))
                } else {
                    None
                };
                let local = if let Some(p) = &shape {
                    vello::kurbo::Shape::bounding_box(p)
                        - vello::kurbo::Vec2::new(bw / 2.0, bh / 2.0)
                } else {
                    Rect::new(-bw / 2.0, -bh / 2.0, bw / 2.0, bh / 2.0)
                };
                grow(&mut bounds, tr.transform_rect_bbox(local.inflate(pad, pad)));
                if group {
                    scene.push_layer(
                        Fill::NonZero,
                        Mix::Normal,
                        o as f32,
                        tr,
                        &Rect::new(-bw, -bh, bw, bh).inflate(sw, sw),
                    );
                }
                if k == "box" {
                    let r = num(op, "radius", 0.0).min(bw / 2.0).min(bh / 2.0).max(0.0);
                    let rect = Rect::new(-bw / 2.0, -bh / 2.0, bw / 2.0, bh / 2.0);
                    if op.get("shadow").and_then(Value::as_bool).unwrap_or(false) {
                        for (dy, blur, spread, alpha) in
                            [(30.0, 80.0, -30.0, 0.35), (8.0, 24.0, -12.0, 0.18)]
                        {
                            let sr =
                                rect.inflate(spread, spread) + vello::kurbo::Vec2::new(0.0, dy);
                            scene.draw_blurred_rounded_rect(
                                tr,
                                sr,
                                Color::new([
                                    15.0 / 255.0,
                                    17.0 / 255.0,
                                    21.0 / 255.0,
                                    (alpha * a) as f32,
                                ]),
                                (r + spread).max(0.0),
                                blur / 2.0,
                            );
                        }
                    }
                    // CSS box-shadow layers [dx, dy, blur, spread, colour], back to front as CSS lists them front to back
                    for sh in op
                        .get("shadows")
                        .and_then(Value::as_array)
                        .map(|v| v.iter().rev().collect::<Vec<_>>())
                        .unwrap_or_default()
                    {
                        let v = sh.as_array().unwrap();
                        let n = |i: usize| v[i].as_f64().unwrap_or(0.0);
                        if let Some(c) = v[4].as_str().and_then(|c| color(c, a)) {
                            let sr = rect.inflate(n(3), n(3)) + vello::kurbo::Vec2::new(n(0), n(1));
                            scene.draw_blurred_rounded_rect(
                                tr,
                                sr,
                                c,
                                (r + n(3)).max(0.0),
                                n(2) / 2.0,
                            );
                        }
                    }
                    // radii: [top-left, top-right, bottom-right, bottom-left], in place of one radius
                    let corners = |inset: f64| -> RoundedRectRadii {
                        match op.get("radii").and_then(Value::as_array) {
                            Some(v) => {
                                let c = |i: usize| {
                                    (v.get(i).and_then(Value::as_f64).unwrap_or(0.0) - inset)
                                        .min(bw / 2.0)
                                        .min(bh / 2.0)
                                        .max(0.0)
                                };
                                RoundedRectRadii::new(c(0), c(1), c(2), c(3))
                            }
                            None => RoundedRectRadii::from_single_radius((r - inset).max(0.0)),
                        }
                    };
                    if let Some(c) = fill.and_then(|f| color(f, a)) {
                        scene.fill(
                            Fill::NonZero,
                            tr,
                            c,
                            None,
                            &RoundedRect::from_rect(rect, corners(0.0)),
                        );
                    }
                    // CSS border, box-sizing border-box: drawn inside the box
                    if let Some(c) = stroke.and_then(|f| color(f, a)) {
                        let inner = rect.inflate(-sw / 2.0, -sw / 2.0);
                        scene.stroke(
                            &Stroke::new(sw),
                            tr,
                            c,
                            None,
                            &RoundedRect::from_rect(inner, corners(sw / 2.0)),
                        );
                    }
                } else {
                    let p = shape.unwrap_or_default();
                    let tr = tr * Affine::translate((-bw / 2.0, -bh / 2.0));
                    let fo = num(op, "fillOpacity", 1.0);
                    if let Some(c) = fill.filter(|_| fo > 0.0).and_then(|f| color(f, a * fo)) {
                        scene.fill(Fill::NonZero, tr, c, None, &p);
                    }
                    let start = num(op, "drawStart", 0.0).clamp(0.0, 1.0);
                    let len = op
                        .get("draw")
                        .and_then(Value::as_f64)
                        .map(|d| d.clamp(0.0, 1.0 - start))
                        .unwrap_or(1.0);
                    if let Some(c) = stroke.and_then(|f| color(f, a)) {
                        if len >= 1.0 {
                            scene.stroke(&svg_stroke(sw), tr, c, None, &p);
                        } else if len > 0.0005 {
                            scene.stroke(
                                &svg_stroke(sw),
                                tr,
                                c,
                                None,
                                &trim(&p, start, start + len),
                            );
                        }
                    }
                }
                if group {
                    scene.pop_layer();
                }
                if clip.is_some() {
                    scene.pop_layer();
                }
            }
            _ => {}
        }
    }
    n
}

/// A filtered layer waiting to be drawn: its scene in frame px, the corner and size of its texture, its filter, the
/// texture its image reads, how deep it sits in other filtered layers, and where it lands on the atlas.
struct Job {
    scene: Scene,
    origin: (f64, f64),
    size: (u32, u32),
    pre: (u32, u32),
    steps: Vec<Step>,
    out: wgpu::Texture,
    depth: usize,
    at: (u32, u32),
}

/// The widest an atlas of filtered layers gets.
const ATLAS: u32 = 4096;

/// A row or column of a component (a stack op): laid out here, where text can be measured, into its box (a rounded
/// rect with its fill and inside stroke, `radii` for corners of their own) and its children placed along it. The box
/// is a fixed w / h or its content and padding (pad: [across, start, end]). Along it the run is centred, or starts at
/// the padding with justify "start"; a child with `grow` takes its share of the room left. Across it a child is
/// centred, or starts at the padding with align "start". A child with a `slot` takes only that much of the run and is
/// clipped to it. A stack may hold stacks. Every child takes the stack's transform and opacity.
fn expand_stacks(ops: &mut Vec<Value>, tx: &mut Text) {
    if !ops.iter().any(|o| txt(o, "k") == Some("stack")) {
        return;
    }
    let mut out = Vec::with_capacity(ops.len());
    for op in ops.drain(..) {
        if txt(&op, "k") != Some("stack") {
            out.push(op);
            continue;
        }
        let m = mat(&op);
        place_stack(op, m, None, &mut out, tx);
    }
    *ops = out;
}

fn stack_pad(op: &Value) -> (f64, f64, f64) {
    let pv = |i: usize| op["pad"].get(i).and_then(Value::as_f64);
    let start = pv(1).unwrap_or(0.0);
    (pv(0).unwrap_or(0.0), start, pv(2).unwrap_or(start))
}

/// Whether a stack's child floats out of its run.
fn floats(k: &Value) -> bool {
    k.get("float").and_then(Value::as_bool).unwrap_or(false)
}

/// The size a child takes in a stack: an icon's box, a text's line as laid out, a stack's own size, a path's box
/// times its scale.
fn child_size(k: &Value, tx: &mut Text) -> (f64, f64) {
    if let Some(b) = k.get("box").and_then(Value::as_array) {
        return (b[0].as_f64().unwrap_or(0.0), b[1].as_f64().unwrap_or(0.0));
    }
    match txt(k, "k") {
        Some("text") => {
            let mut probe = k.clone();
            for f in ["x", "y", "rotate"] {
                probe[f] = 0.0.into();
            }
            probe["scale"] = 1.0.into();
            probe.as_object_mut().unwrap().remove("m");
            let fs = num(k, "fontSize", 16.0);
            let r = paint_text(&mut Scene::new(), &probe, tx);
            ((r.width() - fs).max(0.0), (r.height() - fs).max(0.0))
        }
        Some("stack") => {
            let (w, h) = stack_size(k, tx);
            let s = num(k, "scale", 1.0);
            (w * s, h * s)
        }
        _ => {
            let s = num(k, "scale", 1.0);
            (num(k, "w", 0.0) * s, num(k, "h", 0.0) * s)
        }
    }
}

/// A stack's box: its fixed w / h, or what its children and padding take.
fn stack_size(op: &Value, tx: &mut Text) -> (f64, f64) {
    let row = txt(op, "dir") != Some("column");
    let kids: Vec<Value> = op["children"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|k| !floats(k))
        .collect();
    let (pa, ps, pe) = stack_pad(op);
    let gap = num(op, "gap", 0.0);
    let (mut along, mut across) = (0.0f64, 0.0f64);
    for k in &kids {
        let s = child_size(k, tx);
        along += k
            .get("slot")
            .and_then(Value::as_f64)
            .unwrap_or(if row { s.0 } else { s.1 });
        across = across.max(if row { s.1 } else { s.0 });
    }
    along += gap * kids.len().saturating_sub(1) as f64;
    let (cw, ch) = if row {
        (along + ps + pe, across + 2.0 * pa)
    } else {
        (across + 2.0 * pa, along + ps + pe)
    };
    let fixed = |f: &str, v: f64| {
        if num(op, f, 0.0) > 0.0 {
            num(op, f, 0.0)
        } else {
            v
        }
    };
    (fixed("w", cw), fixed("h", ch))
}

/// Lays a stack out into its box op and its children, in `parent` (the matrix of the stack it sits in, if any; a
/// child's own x / y / rotate / scale then place it in that).
fn place_stack(
    op: Value,
    parent: Affine,
    size: Option<(f64, f64)>,
    out: &mut Vec<Value>,
    tx: &mut Text,
) {
    let row = txt(&op, "dir") != Some("column");
    let (fl, kids): (Vec<Value>, Vec<Value>) = op["children"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .partition(floats);
    let sizes: Vec<(f64, f64)> = kids.iter().map(|k| child_size(k, tx)).collect();
    let slots: Vec<Option<f64>> = kids
        .iter()
        .map(|k| k.get("slot").and_then(Value::as_f64))
        .collect();
    let (pa, ps, pe) = stack_pad(&op);
    let gap = num(&op, "gap", 0.0);
    let (bw, bh) = size.unwrap_or_else(|| stack_size(&op, tx));
    let along: f64 = sizes
        .iter()
        .zip(&slots)
        .map(|(s, slot)| slot.unwrap_or(if row { s.0 } else { s.1 }))
        .sum::<f64>()
        + gap * sizes.len().saturating_sub(1) as f64;
    let (room, span) = if row {
        (bw - ps - pe, bh - 2.0 * pa)
    } else {
        (bh - ps - pe, bw - 2.0 * pa)
    };
    let grows: f64 = kids.iter().map(|k| num(k, "grow", 0.0).max(0.0)).sum();
    let extra = (room - along).max(0.0);
    let start = txt(&op, "justify") == Some("start") || grows > 0.0;
    let across_start = txt(&op, "align") == Some("start");
    let m = parent
        * Affine::translate((num(&op, "x", 0.0), num(&op, "y", 0.0)))
        * Affine::rotate(num(&op, "rotate", 0.0).to_radians())
        * Affine::scale(num(&op, "scale", 1.0));
    let mv: Vec<Value> = m.as_coeffs().iter().map(|&v| v.into()).collect();
    let o = num(&op, "opacity", 1.0);
    let mut b = serde_json::json!({ "k": "box", "id": op["id"].clone(), "x": 0.0, "y": 0.0, "w": bw, "h": bh, "rotate": 0.0, "scale": 1.0, "opacity": o,
        "radius": num(&op, "radius", 0.0), "strokeWidth": num(&op, "strokeWidth", 0.0), "shadow": false, "m": mv.clone() });
    for f in ["fill", "stroke"] {
        if let Some(c) = txt(&op, f).filter(|c| *c != "transparent") {
            b[f] = c.into();
        }
    }
    for f in ["shadows", "radii"] {
        if let Some(v) = op.get(f).filter(|v| v.is_array()) {
            b[f] = v.clone();
        }
    }
    if num(&op, "strokeWidth", 0.0) <= 0.0 {
        b.as_object_mut().unwrap().remove("stroke");
    }
    if b.get("fill").is_some() || b.get("stroke").is_some() || b.get("shadows").is_some() {
        out.push(b);
    }
    let lo = if row { -bw / 2.0 } else { -bh / 2.0 };
    let mut at = if start {
        lo + ps
    } else {
        -along / 2.0 + (ps - pe) / 2.0
    };
    for ((mut k, s), slot) in kids.into_iter().zip(sizes).zip(slots) {
        let grow = if grows > 0.0 {
            extra * num(&k, "grow", 0.0).max(0.0) / grows
        } else {
            0.0
        };
        let (sa, sx) = if row { (s.0, s.1) } else { (s.1, s.0) };
        let size = sa + grow;
        let len = slot.unwrap_or(size);
        let c_along = at + size / 2.0;
        let c_across = if across_start {
            -span / 2.0 + sx / 2.0
        } else {
            0.0
        };
        let (cx, cy) = if row {
            (c_along, c_across)
        } else {
            (c_across, c_along)
        };
        if let Some(slot) = slot {
            if slot <= 0.0 {
                at += gap;
                continue;
            }
            let (w, h) = if row { (len, bh) } else { (bw, len) };
            let (x, y) = if row {
                (at + len / 2.0, 0.0)
            } else {
                (0.0, at + len / 2.0)
            };
            k["clip"] = serde_json::json!({ "x": x, "y": y, "w": w, "h": h, "r": 0.0 });
        }
        at += len + gap;
        k["x"] = (num(&k, "x", 0.0) + cx).into();
        k["y"] = (num(&k, "y", 0.0) + cy).into();
        k["opacity"] = (num(&k, "opacity", 1.0) * o).into();
        if txt(&k, "k") == Some("stack") {
            // a grown stack takes the room it was given along its parent's run
            let own = stack_size(&k, tx);
            let fit = if row { (size, own.1) } else { (own.0, size) };
            place_stack(k, m, Some(if grow > 0.0 { fit } else { own }), out, tx);
            continue;
        }
        k["m"] = Value::Array(mv.clone());
        out.push(k);
    }
    // floating children sit out of the run, their x / y their top-left corner from the box's (CSS position: absolute)
    for mut k in fl {
        let (w, h) = child_size(&k, tx);
        k["x"] = (num(&k, "x", 0.0) - bw / 2.0 + w / 2.0).into();
        k["y"] = (num(&k, "y", 0.0) - bh / 2.0 + h / 2.0).into();
        k["opacity"] = (num(&k, "opacity", 1.0) * o).into();
        if txt(&k, "k") == Some("stack") {
            place_stack(k, m, None, out, tx);
            continue;
        }
        k["m"] = Value::Array(mv.clone());
        out.push(k);
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out = args.get(1).cloned().unwrap_or(".".into());
    let raw = args.iter().any(|a| a == "--raw");
    let matte = args
        .iter()
        .position(|a| a == "--matte")
        .and_then(|i| args.get(i + 1))
        .and_then(|c| color(c, 1.0))
        .unwrap_or(Color::BLACK);
    let font_dir = args
        .iter()
        .position(|a| a == "--fonts")
        .and_then(|i| args.get(i + 1))
        .cloned()
        .unwrap_or("/tmp/moga-fonts".into());
    let mut tx = Text {
        media: Default::default(),
        fcx: fonts(&font_dir),
        lcx: LayoutContext::new(),
        layout: Layout::new(),
        shapes: Default::default(),
    };
    let instance =
        wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        ..Default::default()
    }))
    .expect("adapter");
    let (device, queue) =
        pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
            .expect("device");
    let mut renderer = Renderer::new(
        &device,
        RendererOptions {
            antialiasing_support: vello::AaSupport::area_only(),
            ..Default::default()
        },
    )
    .unwrap();
    let mut fx = Fx::new(&device);
    // filtered layers: each frame's k-th one draws through pool[k], an image whose pixels come from a GPU texture
    let mut pool: std::collections::HashMap<
        (u32, u32),
        Vec<(vello::peniko::ImageData, wgpu::Texture)>,
    > = Default::default();
    let mut atlas: std::collections::HashMap<(u32, u32), wgpu::Texture> = Default::default();
    let mut atlas_used: std::collections::HashSet<(u32, u32)> = Default::default();
    let mut scenes = vec![Scene::new()];
    let mut cur: Option<(u32, u32, wgpu::Texture, wgpu::TextureView, wgpu::Buffer)> = None;
    let mut stdout = std::io::BufWriter::with_capacity(1 << 24, std::io::stdout().lock());
    let (mut frames, mut ops, mut t_paint, mut t_parse) = (0u32, 0usize, 0.0, 0.0);
    // MOGAPAINT_PROFILE=1: where a frame's time goes (building the scenes, the filtered layers, the frame, readback),
    // waiting for the GPU after each
    let prof = std::env::var("MOGAPAINT_PROFILE").is_ok();
    let mut stage = [0f64; 6];
    let t0 = Instant::now();
    for line in std::io::stdin().lock().lines() {
        let a = Instant::now();
        let line = line.unwrap();
        if line.trim().is_empty() {
            continue;
        }
        let fr: Value = serde_json::from_str(&line).unwrap();
        t_parse += a.elapsed().as_secs_f64();
        let b = Instant::now();
        let (w, h) = (
            fr["width"].as_u64().unwrap() as u32,
            fr["height"].as_u64().unwrap() as u32,
        );
        if cur.as_ref().map(|c| (c.0, c.1)) != Some((w, h)) {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: None,
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8Unorm,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            });
            let view = tex.create_view(&Default::default());
            let bpr = (w * 4).div_ceil(256) * 256;
            let buf = device.create_buffer(&wgpu::BufferDescriptor {
                label: None,
                size: (bpr * h) as u64,
                usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                mapped_at_creation: false,
            });
            cur = Some((w, h, tex, view, buf));
        }
        let (_, _, tex, view, buf) = cur.as_ref().unwrap();
        scenes.truncate(1);
        scenes[0].reset();
        // a filtered layer is drawn on a texture as big as what it covers and the filter's reach (a margin round the
        // frame included, so a blur takes in what lies just off it, as Chrome's layer does)
        let mut used: std::collections::HashMap<(u32, u32), usize> = Default::default();
        // a filtered layer is recorded here and drawn later with the others at its depth, on one atlas: one Vello
        // render for all of them instead of one each (its image is bound to its texture now and filled before use)
        let mut jobs: Vec<Job> = Vec::new();
        let mut layer = |sub: Scene, st: Vec<Step>, r: Rect, depth: usize| {
            // sizes in steps of 64 px, so a moving layer reuses its textures frame after frame
            let (lw, lh) = (
                (r.width() as u32).div_ceil(64) * 64,
                (r.height() as u32).div_ceil(64) * 64,
            );
            let r = Rect::new(r.x0, r.y0, r.x0 + lw as f64, r.y0 + lh as f64);
            // the image: the layer's size, or smaller when its filter ends in a wide blur
            let ok = fx::out_scale(&st);
            let (iw, ih) = (lw / ok.0, lh / ok.1);
            let k = used.entry((iw, ih)).or_insert(0);
            let slot = pool.entry((iw, ih)).or_default();
            if slot.len() <= *k {
                let img = vello::peniko::ImageData {
                    data: vello::peniko::Blob::new(Arc::new(vec![0u8; (iw * ih * 4) as usize])),
                    format: vello::peniko::ImageFormat::Rgba8,
                    alpha_type: vello::peniko::ImageAlphaType::AlphaPremultiplied,
                    width: iw,
                    height: ih,
                };
                slot.push((
                    img,
                    fx::target(
                        &device,
                        iw,
                        ih,
                        wgpu::TextureFormat::Rgba8Unorm,
                        wgpu::TextureUsages::COPY_SRC,
                    ),
                ));
            }
            let (img, out) = &slot[*k];
            *k += 1;
            renderer.override_image(
                img,
                Some(wgpu::TexelCopyTextureInfoBase {
                    texture: out.clone(),
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                }),
            );
            jobs.push(Job {
                scene: sub,
                origin: (r.x0, r.y0),
                size: (lw, lh),
                pre: fx::prescale(&st),
                steps: st,
                out: out.clone(),
                depth,
                at: (0, 0),
            });
            (img.clone(), r, ok)
        };
        let mut fr = fr;
        if let Some(list) = fr.get_mut("ops").and_then(Value::as_array_mut) {
            expand_stacks(list, &mut tx);
        }
        ops += paint(&mut scenes, &fr, w as f64, h as f64, &mut tx, &mut layer);
        drop(layer);
        let mut lap = Instant::now();
        if prof {
            stage[0] += b.elapsed().as_secs_f64();
        }
        // the deepest first: a layer's scene draws the images of the layers inside it
        jobs.sort_by(|a, b| b.depth.cmp(&a.depth));
        let mut i = 0;
        while i < jobs.len() {
            let d = jobs[i].depth;
            let mut end = i;
            while end < jobs.len() && jobs[end].depth == d {
                end += 1;
            }
            // shelves across an atlas ATLAS px wide; a batch closes when the next shelf would not fit its height
            let mut start = i;
            while start < end {
                let (mut x, mut y, mut shelf, mut n) = (0u32, 0u32, 0u32, start);
                while n < end {
                    let (lw, lh) = (
                        jobs[n].size.0 / jobs[n].pre.0,
                        jobs[n].size.1 / jobs[n].pre.1,
                    );
                    if x + lw > ATLAS {
                        x = 0;
                        y += shelf;
                        shelf = 0;
                    }
                    if y + lh > ATLAS && n > start {
                        break;
                    }
                    jobs[n].at = (x, y);
                    x += lw;
                    shelf = shelf.max(lh);
                    n += 1;
                }
                let drawn = |j: &Job| (j.size.0 / j.pre.0, j.size.1 / j.pre.1);
                let (aw, ah) = (
                    jobs[start..n]
                        .iter()
                        .map(|j| j.at.0 + drawn(j).0)
                        .max()
                        .unwrap(),
                    jobs[start..n]
                        .iter()
                        .map(|j| j.at.1 + drawn(j).1)
                        .max()
                        .unwrap(),
                );
                let mut sheet = Scene::new();
                for j in &jobs[start..n] {
                    let (x, y) = (j.at.0 as f64, j.at.1 as f64);
                    // a layer blurred wide is drawn smaller to begin with: its pixels would only be averaged away
                    let (dw, dh) = drawn(j);
                    sheet.push_clip_layer(
                        Fill::NonZero,
                        Affine::IDENTITY,
                        &Rect::new(x, y, x + dw as f64, y + dh as f64),
                    );
                    let shrink =
                        Affine::scale_non_uniform(1.0 / j.pre.0 as f64, 1.0 / j.pre.1 as f64);
                    sheet.append(
                        &j.scene,
                        Some(
                            Affine::translate((x, y))
                                * shrink
                                * Affine::translate((-j.origin.0, -j.origin.1)),
                        ),
                    );
                    sheet.pop_layer();
                }
                let key = (aw.div_ceil(256) * 256, ah.div_ceil(256) * 256);
                let at = atlas.entry(key).or_insert_with(|| {
                    fx::target(
                        &device,
                        key.0,
                        key.1,
                        wgpu::TextureFormat::Rgba8Unorm,
                        wgpu::TextureUsages::empty(),
                    )
                });
                renderer
                    .render_to_texture(
                        &device,
                        &queue,
                        &sheet,
                        &at.create_view(&Default::default()),
                        &RenderParams {
                            base_color: Color::TRANSPARENT,
                            width: key.0,
                            height: key.1,
                            antialiasing_method: AaConfig::Area,
                        },
                    )
                    .unwrap();
                if prof {
                    device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
                    stage[4] += lap.elapsed().as_secs_f64();
                    stage[5] += (key.0 * key.1) as f64;
                    lap = Instant::now();
                }
                let mut enc = device.create_command_encoder(&Default::default());
                for j in &jobs[start..n] {
                    fx.apply(&device, at, j.at, j.size, j.pre, &j.steps, &j.out);
                }
                fx.flush(&device, &queue, &mut enc);
                queue.submit([enc.finish()]);
                atlas_used.insert(key);
                start = n;
            }
            i = end;
        }
        pool.retain(|k, _| used.contains_key(k));
        atlas.retain(|k, _| atlas_used.contains(k));
        atlas_used.clear();
        if prof {
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            stage[1] += lap.elapsed().as_secs_f64();
            lap = Instant::now();
        }
        fx.frame_end(|t| {
            pool.values().flatten().any(|(_, o)| o == t) || atlas.values().any(|a| a == t)
        });
        renderer
            .render_to_texture(
                &device,
                &queue,
                &scenes[0],
                view,
                &RenderParams {
                    base_color: matte,
                    width: w,
                    height: h,
                    antialiasing_method: AaConfig::Area,
                },
            )
            .unwrap();
        if prof {
            device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
            stage[2] += lap.elapsed().as_secs_f64();
            lap = Instant::now();
        }
        let bpr = (w * 4).div_ceil(256) * 256;
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            tex.as_image_copy(),
            wgpu::TexelCopyBufferInfo {
                buffer: buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(bpr),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        queue.submit([enc.finish()]);
        let sl = buf.slice(..);
        sl.map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = sl.get_mapped_range().unwrap();
        if prof {
            stage[3] += lap.elapsed().as_secs_f64();
        }
        t_paint += b.elapsed().as_secs_f64();
        let f = fr["frame"].as_u64().unwrap();
        if raw {
            for row in 0..h as usize {
                stdout
                    .write_all(&data[row * bpr as usize..row * bpr as usize + w as usize * 4])
                    .unwrap();
            }
        } else {
            let mut file = std::io::BufWriter::new(
                std::fs::File::create(format!("{out}/f{f:05}.ppm")).unwrap(),
            );
            write!(file, "P6 {w} {h} 255\n").unwrap();
            for row in 0..h as usize {
                for p in data[row * bpr as usize..row * bpr as usize + w as usize * 4].chunks(4) {
                    file.write_all(&p[..3]).unwrap();
                }
            }
        }
        drop(data);
        buf.unmap();
        frames += 1;
    }
    stdout.flush().unwrap();
    if prof {
        let n = frames.max(1) as f64 / 1e3;
        eprintln!(
            "{{\"sceneMs\":{:.2},\"atlasMs\":{:.2},\"atlasMpx\":{:.2},\"filterMs\":{:.2},\"frameMs\":{:.2},\"readbackMs\":{:.2}}}",
            stage[0] / n,
            stage[4] / n,
            stage[5] / n / 1e9,
            stage[1] / n,
            stage[2] / n,
            stage[3] / n
        );
    }
    eprintln!(
        "{{\"painter\":\"vello\",\"adapter\":{:?},\"frames\":{frames},\"ops\":{ops},\"paintMs\":{:.2},\"parseMs\":{:.2},\"wallMs\":{:.2}}}",
        adapter.get_info().name,
        t_paint * 1000.0 / frames.max(1) as f64,
        t_parse * 1000.0 / frames.max(1) as f64,
        t0.elapsed().as_secs_f64() * 1000.0 / frames.max(1) as f64
    );
}
