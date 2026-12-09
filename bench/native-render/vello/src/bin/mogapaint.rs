// Paints MOGA display lists (bench/native-render/moga/display-list.ts: one JSON frame per line on stdin) with Vello on
// the GPU. Writes each frame as <out>/f<frame>.ppm (or raw RGBA on stdout with --raw) and prints timing on stderr.
//   node display-list.ts <project> <composition> 0 359 | mogapaint <out dir> [--raw] [--matte #rrggbb] [--fonts <dir>]
// Text needs the stage's faces unpacked first: python3 moga/fonts.py /tmp/moga-fonts (the default --fonts).
use std::borrow::Cow;
use std::io::{BufRead, Write};
use std::sync::Arc;
use parley::fontique::{Blob, Collection, CollectionOptions, FontInfoOverride, FontWeight, SourceCache, UnicodeRangeSet};
use parley::{Alignment, AlignmentOptions, FontContext, FontFamily, FontFeatures, FontFamilyName, InlineBox, Layout, LayoutContext, LineHeight, PositionedLayoutItem, StyleProperty, TextWrapMode};
use std::time::Instant;
use serde_json::Value;
use vello::kurbo::{Affine, BezPath, Cap, Join, ParamCurve, ParamCurveArclen, PathSeg, Rect, RoundedRect, Stroke};
use vello::peniko::{color::{parse_color, AlphaColor, Srgb}, Color, Fill, Mix};
use vello::wgpu;
use vello::{AaConfig, RenderParams, Renderer, RendererOptions, Scene};

fn color(s: &str, alpha: f64) -> Option<Color> {
    let c: AlphaColor<Srgb> = parse_color(s).ok()?.to_alpha_color();
    Some(c.multiply_alpha(alpha as f32))
}
/// An op's group matrix (CSS matrix(a, b, c, d, e, f) order, as kurbo's), identity when it has none.
fn mat(v: &Value) -> Affine {
    v.get("m").and_then(Value::as_array).map(|m| { let a: Vec<f64> = m.iter().map(|x| x.as_f64().unwrap_or(0.0)).collect(); Affine::new([a[0], a[1], a[2], a[3], a[4], a[5]]) }).unwrap_or(Affine::IDENTITY)
}
/// A clip shape of a push, in its own matrix or the push's.
fn clip_shape(scene: &mut Scene, c: &Value, m: Affine) {
    let m = if c.get("m").is_some() { mat(c) } else { m };
    if let Some(r) = c.get("rect").and_then(Value::as_array) {
        let r: Vec<f64> = r.iter().map(|x| x.as_f64().unwrap()).collect();
        scene.push_clip_layer(Fill::NonZero, m, &RoundedRect::new(r[0], r[1], r[2], r[3], num(c, "r", 0.0)));
    } else if let Some(r) = c.get("circle").and_then(Value::as_array) {
        let r: Vec<f64> = r.iter().map(|x| x.as_f64().unwrap()).collect();
        scene.push_clip_layer(Fill::NonZero, m, &vello::kurbo::Circle::new((r[0], r[1]), r[2]));
    } else if let Some(p) = c.get("poly").and_then(Value::as_array) {
        let mut b = BezPath::new();
        for (i, q) in p.iter().enumerate() { let pt = (q[0].as_f64().unwrap(), q[1].as_f64().unwrap()); if i == 0 { b.move_to(pt) } else { b.line_to(pt) } }
        b.close_path();
        scene.push_clip_layer(Fill::NonZero, m, &b);
    }
}
fn num(v: &Value, k: &str, d: f64) -> f64 { v.get(k).and_then(Value::as_f64).unwrap_or(d) }
fn txt<'a>(v: &'a Value, k: &str) -> Option<&'a str> { v.get(k).and_then(Value::as_str) }

/// A shape's stroke as the stage styles its path: round caps and joins.
fn svg_stroke(w: f64) -> Stroke { Stroke::new(w).with_caps(Cap::Round).with_join(Join::Round) }

/// The stage's faces (fonts.py's manifest), each under its CSS family with its unicode-range, so a character finds its
/// face as Chrome's @font-face fallback finds it.
fn fonts(dir: &str) -> FontContext {
    let mut collection = Collection::new(CollectionOptions { shared: false, system_fonts: false });
    let manifest: Value = serde_json::from_slice(&std::fs::read(format!("{dir}/manifest.json")).expect("fonts: run moga/fonts.py <dir> first")).unwrap();
    for f in manifest.as_array().unwrap() {
        let data = std::fs::read(format!("{dir}/{}", txt(f, "file").unwrap())).unwrap();
        let ranges = UnicodeRangeSet::new(f["ranges"].as_array().unwrap().iter().map(|r| r[0].as_u64().unwrap() as u32..=r[1].as_u64().unwrap() as u32));
        let w = f["weight"].as_array().unwrap();
        collection.register_fonts(Blob::new(Arc::new(data)), Some(FontInfoOverride {
            family_name: txt(f, "family"),
            weight: if w.len() == 1 { Some(FontWeight::new(w[0].as_f64().unwrap() as f32)) } else { None },
            unicode_range: Some(&ranges),
            ..Default::default()
        }));
    }
    FontContext { collection, source_cache: SourceCache::default() }
}

struct Text { fcx: FontContext, lcx: LayoutContext<u32>, layout: Layout<u32> }

/// A text layer as the stage lays it out: a box centred on (x, y), as wide as its text (or w), lines 1.15em apart,
/// each span of its line drawn with its own opacity, and a split unit moved and scaled about its own centre.
fn paint_text(scene: &mut Scene, op: &Value, tx: &mut Text) {
    let fs = num(op, "fontSize", 16.0) as f32;
    let spans = op["spans"].as_array().unwrap();
    let mut text = String::new();
    let mut ranges = Vec::new();
    // white-space: nowrap and normal collapse a run of spaces into one and drop it at the line's start and end
    let mut space = true;
    for s in spans {
        let a = text.len();
        if s.get("caret").is_some() { text.push('\u{FFFC}'); space = false; }
        for c in txt(s, "t").unwrap_or("").chars() {
            if matches!(c, ' ' | '\t' | '\n' | '\r') { if !space { text.push(' '); } space = true; } else { text.push(c); space = false; }
        }
        ranges.push(a..text.len());
    }
    if text.ends_with(' ') {
        text.pop();
        let end = text.len();
        for r in ranges.iter_mut() { r.start = r.start.min(end); r.end = r.end.min(end); }
    }
    let fam: Vec<FontFamilyName> = op["family"].as_array().unwrap().iter().map(|f| FontFamilyName::Named(Cow::Owned(f.as_str().unwrap().to_string()))).collect();
    let mut b = tx.lcx.ranged_builder(&mut tx.fcx, &text, 1.0, false);
    b.push_default(StyleProperty::FontFamily(FontFamily::List(Cow::Owned(fam))));
    b.push_default(StyleProperty::FontSize(fs));
    b.push_default(StyleProperty::FontWeight(FontWeight::new(num(op, "fontWeight", 700.0) as f32)));
    b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(1.15)));
    b.push_default(StyleProperty::LetterSpacing(num(op, "letterSpacing", -0.01) as f32 * fs));
    let wrap = op.get("wrap").and_then(Value::as_bool).unwrap_or(false);
    b.push_default(StyleProperty::TextWrapMode(if wrap { TextWrapMode::Wrap } else { TextWrapMode::NoWrap }));
    for (i, (s, r)) in spans.iter().zip(&ranges).enumerate() {
        b.push(StyleProperty::Brush(i as u32), r.clone());
        // a unit is an inline block, shaped on its own: no kerning or ligature reaches across it
        if s.get("unit").is_some() && txt(s, "t").map(|t| t.chars().count() == 1).unwrap_or(false) {
            b.push(StyleProperty::FontFeatures(FontFeatures::Source(Cow::Borrowed("\"kern\" 0, \"liga\" 0, \"clig\" 0, \"calt\" 0"))), r.clone());
        }
        if let Some(wt) = s.get("wt").and_then(Value::as_f64) { b.push(StyleProperty::FontWeight(FontWeight::new(wt as f32)), r.clone()); }
        if s.get("caret").is_some() {
            // .caret: an inline block 0.07em wide and 1em tall after a 0.04em margin, its bottom 0.12em under the baseline
            b.push_inline_box(InlineBox { id: i as u64, index: r.start, width: 0.11 * fs, height: fs, baseline: Some(0.88 * fs), vertical_align: Default::default() });
        }
    }
    b.build_into(&mut tx.layout, &text);
    let w = num(op, "w", 0.0) as f32;
    tx.layout.set_alignment(match txt(op, "align").unwrap_or("center") { "left" | "start" => Alignment::Left, "right" | "end" => Alignment::Right, _ => Alignment::Center }, AlignmentOptions::default());
    tx.layout.break_all_lines(if w > 0.0 { Some(w) } else { None });
    let bw = if w > 0.0 { w as f64 } else { tx.layout.full_width() as f64 };
    let bh = tx.layout.height() as f64;
    let (o, sc) = (num(op, "opacity", 1.0), num(op, "scale", 1.0));
    let tr = mat(op) * Affine::translate((num(op, "x", 0.0), num(op, "y", 0.0))) * Affine::rotate(num(op, "rotate", 0.0).to_radians()) * Affine::scale(sc) * Affine::translate((-bw / 2.0, -bh / 2.0));
    // a box only moved (no turn, no scale): Chrome paints it on a whole-pixel row (its x keeps its fraction)
    let tr = if { let c = tr.as_coeffs(); c[0] == 1.0 && c[1] == 0.0 && c[2] == 0.0 && c[3] == 1.0 } {
        let c = tr.as_coeffs(); Affine::translate((0.0, c[5].round() - c[5])) * tr
    } else { tr };
    let color = txt(op, "color").and_then(|c| color(c, 1.0)).unwrap_or(Color::BLACK);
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
                    if s.get("hide").is_some() { continue; }
                    let a = o * num(s, "o", 1.0);
                    if a <= 0.001 { continue; }
                    let mut t = tr;
                    if s.get("unit").is_some() {
                        let (x0, x1, y0, y1) = units[i].unwrap();
                        let (cx, cy) = (((x0 + x1) / 2.0) as f64, ((y0 + y1) / 2.0) as f64);
                        t = t * Affine::translate((cx, cy + num(s, "dy", 0.0))) * Affine::scale(num(s, "sc", 1.0)) * Affine::translate((-cx, -cy));
                    }
                    let run = g.run();
                    let syn = run.synthesis();
                    let coords: Vec<i16> = run.normalized_coords().iter().map(|c| c.to_bits()).collect();
                    // Chrome snaps an upright line's baseline to a whole pixel (glyphs keep their subpixel x)
                    if t.as_coeffs()[1] == 0.0 && t.as_coeffs()[2] == 0.0 && t.as_coeffs()[3] == 1.0 {
                        let y = t.as_coeffs()[5] + g.baseline() as f64;
                        t = Affine::translate((0.0, y.round() - y)) * t;
                    }
                    let mut d = scene.draw_glyphs(run.font()).font_size(run.font_size()).transform(t).normalized_coords(&coords).brush(color.multiply_alpha(a as f32));
                    if syn.embolden() {
                        // Skia's fake bold: the outline grows by size × (1/24 at 9px … 1/32 from 36px), half each side
                        let k = ((run.font_size() as f64 - 9.0) / 27.0).clamp(0.0, 1.0);
                        let e = run.font_size() as f64 * (1.0 / 24.0 + (1.0 / 32.0 - 1.0 / 24.0) * k) / 2.0;
                        d = d.font_embolden(vello::FontEmbolden::new(vello::kurbo::Diagonal2::new(e, e)));
                    }
                    if let Some(sk) = syn.skew() { d = d.glyph_transform(Some(Affine::skew((sk as f64).to_radians().tan(), 0.0))); }
                    d.draw(Fill::NonZero, g.positioned_glyphs().map(|p| vello::Glyph { id: p.id, x: p.x, y: p.y }));
                }
                PositionedLayoutItem::InlineBox(ib) => {
                    let a = o * num(&spans[ib.id as usize], "o", 1.0);
                    if a > 0.001 {
                        let r = Rect::new((ib.x + 0.04 * fs) as f64, ib.y as f64, (ib.x + 0.11 * fs) as f64, (ib.y + fs) as f64);
                        scene.fill(Fill::NonZero, tr, color.multiply_alpha(a as f32), None, &r);
                    }
                }
            }
        }
    }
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
        if s1 <= a || s0 >= b || *l <= 0.0 { open = false; continue; }
        let t0 = if a > s0 { s.inv_arclen(a - s0, 1e-3) } else { 0.0 };
        let t1 = if b < s1 { s.inv_arclen(b - s0, 1e-3) } else { 1.0 };
        let sub = s.subsegment(t0..t1);
        if !open { out.move_to(sub.start()); open = true; }
        match sub { PathSeg::Line(l) => out.line_to(l.p1), PathSeg::Quad(q) => out.quad_to(q.p1, q.p2), PathSeg::Cubic(c) => out.curve_to(c.p1, c.p2, c.p3) }
    }
    out
}

fn paint(scene: &mut Scene, frame: &Value, w: f64, h: f64, tx: &mut Text) -> usize {
    let mut n = 0;
    // each open push: how many layers it pushed, and its wipe mask (from x, to x, matrix)
    let mut stack: Vec<(usize, Option<(f64, f64, Affine)>)> = Vec::new();
    for op in frame["ops"].as_array().unwrap() {
        n += 1;
        match txt(op, "k").unwrap() {
            "push" => {
                let m = mat(op);
                let clips = op["clips"].as_array().cloned().unwrap_or_default();
                for c in &clips { clip_shape(scene, c, m); }
                let alpha = num(op, "alpha", 1.0) as f32;
                let mask = op.get("mask").and_then(Value::as_array).map(|a| (a[0].as_f64().unwrap(), a[1].as_f64().unwrap(), m));
                // a group layer when it fades or is masked: CSS opacity and mask-image composite the group as one
                let own = alpha < 1.0 || mask.is_some();
                if own { scene.push_layer(Fill::NonZero, Mix::Normal, alpha, Affine::IDENTITY, &Rect::new(0.0, 0.0, w, h)); }
                stack.push((clips.len() + own as usize, mask));
            }
            "pop" => {
                let (k, mask) = stack.pop().unwrap_or((0, None));
                if let Some((x0, x1, m)) = mask {
                    // mask-image: linear-gradient(90deg, #000 x0, transparent x1): opaque left of x0, clear right of x1
                    scene.push_luminance_mask_layer(Fill::NonZero, 1.0, Affine::IDENTITY, &Rect::new(0.0, 0.0, w, h));
                    let g = vello::peniko::Gradient::new_linear((x0, 0.0), (x1, 0.0)).with_stops([Color::WHITE, Color::BLACK]);
                    scene.fill(Fill::NonZero, m, &g, None, &Rect::new(-w * 4.0, -h * 4.0, w * 5.0, h * 5.0));
                    scene.pop_layer();
                }
                for _ in 0..k { scene.pop_layer(); }
            }
            "text" => {
                let clip = op.get("clip").filter(|c| c.is_object());
                if let Some(c) = clip {
                    let (cx, cy, cw, ch) = (num(c, "x", 0.0), num(c, "y", 0.0), num(c, "w", 0.0), num(c, "h", 0.0));
                    scene.push_clip_layer(Fill::NonZero, mat(op), &RoundedRect::new(cx - cw / 2.0, cy - ch / 2.0, cx + cw / 2.0, cy + ch / 2.0, num(c, "r", 0.0)));
                }
                paint_text(scene, op, tx);
                if clip.is_some() { scene.pop_layer(); }
            }
            "fill" => { if let Some(c) = color(txt(op, "color").unwrap(), 1.0) { scene.fill(Fill::NonZero, Affine::IDENTITY, c, None, &Rect::new(0.0, 0.0, w, h)); } }
            k @ ("box" | "path") => {
                let (bw, bh) = (num(op, "w", 0.0), num(op, "h", 0.0));
                let (o, s) = (num(op, "opacity", 1.0), num(op, "scale", 1.0));
                // CSS: translate(x, y) translate(-50%, -50%) rotate scale, about the box's centre
                let tr = mat(op) * Affine::translate((num(op, "x", 0.0), num(op, "y", 0.0))) * Affine::rotate(num(op, "rotate", 0.0).to_radians()) * Affine::scale(s);
                let fill = txt(op, "fill");
                let stroke = txt(op, "stroke");
                let sw = num(op, "strokeWidth", 2.0);
                // one alpha for the whole element when two parts overlap, as CSS opacity does
                let group = o < 1.0 && fill.is_some() && stroke.is_some();
                let a = if group { 1.0 } else { o };
                // clip: a world-space rounded box the element shows only inside
                let clip = op.get("clip").filter(|c| c.is_object());
                if let Some(c) = clip {
                    let (cx, cy, cw, ch) = (num(c, "x", 0.0), num(c, "y", 0.0), num(c, "w", 0.0), num(c, "h", 0.0));
                    scene.push_clip_layer(Fill::NonZero, mat(op), &RoundedRect::new(cx - cw / 2.0, cy - ch / 2.0, cx + cw / 2.0, cy + ch / 2.0, num(c, "r", 0.0)));
                }
                if group { scene.push_layer(Fill::NonZero, Mix::Normal, o as f32, tr, &Rect::new(-bw, -bh, bw, bh).inflate(sw, sw)); }
                if k == "box" {
                    let r = num(op, "radius", 0.0).min(bw / 2.0).min(bh / 2.0).max(0.0);
                    let rect = Rect::new(-bw / 2.0, -bh / 2.0, bw / 2.0, bh / 2.0);
                    if op.get("shadow").and_then(Value::as_bool).unwrap_or(false) {
                        for (dy, blur, spread, alpha) in [(30.0, 80.0, -30.0, 0.35), (8.0, 24.0, -12.0, 0.18)] {
                            let sr = rect.inflate(spread, spread) + vello::kurbo::Vec2::new(0.0, dy);
                            scene.draw_blurred_rounded_rect(tr, sr, Color::new([15.0 / 255.0, 17.0 / 255.0, 21.0 / 255.0, (alpha * a) as f32]), (r + spread).max(0.0), blur / 2.0);
                        }
                    }
                    if let Some(c) = fill.and_then(|f| color(f, a)) { scene.fill(Fill::NonZero, tr, c, None, &RoundedRect::from_rect(rect, r)); }
                    // CSS border, box-sizing border-box: drawn inside the box
                    if let Some(c) = stroke.and_then(|f| color(f, a)) {
                        let inner = rect.inflate(-sw / 2.0, -sw / 2.0);
                        scene.stroke(&Stroke::new(sw), tr, c, None, &RoundedRect::from_rect(inner, (r - sw / 2.0).max(0.0)));
                    }
                } else {
                    let p = BezPath::from_svg(txt(op, "d").unwrap()).unwrap_or_default();
                    let tr = tr * Affine::translate((-bw / 2.0, -bh / 2.0));
                    if let Some(c) = fill.and_then(|f| color(f, a)) { scene.fill(Fill::NonZero, tr, c, None, &p); }
                    let start = num(op, "drawStart", 0.0).clamp(0.0, 1.0);
                    let len = op.get("draw").and_then(Value::as_f64).map(|d| d.clamp(0.0, 1.0 - start)).unwrap_or(1.0);
                    if let Some(c) = stroke.and_then(|f| color(f, a)) {
                        if len >= 1.0 { scene.stroke(&svg_stroke(sw), tr, c, None, &p); }
                        else if len > 0.0005 { scene.stroke(&svg_stroke(sw), tr, c, None, &trim(&p, start, start + len)); }
                    }
                }
                if group { scene.pop_layer(); }
                if clip.is_some() { scene.pop_layer(); }
            }
            _ => {}
        }
    }
    n
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let out = args.get(1).cloned().unwrap_or(".".into());
    let raw = args.iter().any(|a| a == "--raw");
    let matte = args.iter().position(|a| a == "--matte").and_then(|i| args.get(i + 1)).and_then(|c| color(c, 1.0)).unwrap_or(Color::BLACK);
    let font_dir = args.iter().position(|a| a == "--fonts").and_then(|i| args.get(i + 1)).cloned().unwrap_or("/tmp/moga-fonts".into());
    let mut tx = Text { fcx: fonts(&font_dir), lcx: LayoutContext::new(), layout: Layout::new() };
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() })).expect("adapter");
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default())).expect("device");
    let mut renderer = Renderer::new(&device, RendererOptions { antialiasing_support: vello::AaSupport::area_only(), ..Default::default() }).unwrap();
    let mut scene = Scene::new();
    let mut cur: Option<(u32, u32, wgpu::Texture, wgpu::TextureView, wgpu::Buffer)> = None;
    let mut stdout = std::io::BufWriter::with_capacity(1 << 24, std::io::stdout().lock());
    let (mut frames, mut ops, mut t_paint, mut t_parse) = (0u32, 0usize, 0.0, 0.0);
    let t0 = Instant::now();
    for line in std::io::stdin().lock().lines() {
        let a = Instant::now();
        let line = line.unwrap();
        if line.trim().is_empty() { continue; }
        let fr: Value = serde_json::from_str(&line).unwrap();
        t_parse += a.elapsed().as_secs_f64();
        let b = Instant::now();
        let (w, h) = (fr["width"].as_u64().unwrap() as u32, fr["height"].as_u64().unwrap() as u32);
        if cur.as_ref().map(|c| (c.0, c.1)) != Some((w, h)) {
            let tex = device.create_texture(&wgpu::TextureDescriptor { label: None, size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 }, mip_level_count: 1, sample_count: 1,
                dimension: wgpu::TextureDimension::D2, format: wgpu::TextureFormat::Rgba8Unorm, usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC, view_formats: &[] });
            let view = tex.create_view(&Default::default());
            let bpr = (w * 4).div_ceil(256) * 256;
            let buf = device.create_buffer(&wgpu::BufferDescriptor { label: None, size: (bpr * h) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
            cur = Some((w, h, tex, view, buf));
        }
        let (_, _, tex, view, buf) = cur.as_ref().unwrap();
        scene.reset();
        ops += paint(&mut scene, &fr, w as f64, h as f64, &mut tx);
        renderer.render_to_texture(&device, &queue, &scene, view, &RenderParams { base_color: matte, width: w, height: h, antialiasing_method: AaConfig::Area }).unwrap();
        let bpr = (w * 4).div_ceil(256) * 256;
        let mut enc = device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(tex.as_image_copy(), wgpu::TexelCopyBufferInfo { buffer: buf, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(bpr), rows_per_image: Some(h) } },
            wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 });
        queue.submit([enc.finish()]);
        let sl = buf.slice(..);
        sl.map_async(wgpu::MapMode::Read, |_| {});
        device.poll(wgpu::PollType::wait_indefinitely()).unwrap();
        let data = sl.get_mapped_range().unwrap();
        t_paint += b.elapsed().as_secs_f64();
        let f = fr["frame"].as_u64().unwrap();
        if raw {
            for row in 0..h as usize { stdout.write_all(&data[row * bpr as usize..row * bpr as usize + w as usize * 4]).unwrap(); }
        } else {
            let mut file = std::io::BufWriter::new(std::fs::File::create(format!("{out}/f{f:05}.ppm")).unwrap());
            write!(file, "P6 {w} {h} 255\n").unwrap();
            for row in 0..h as usize { for p in data[row * bpr as usize..row * bpr as usize + w as usize * 4].chunks(4) { file.write_all(&p[..3]).unwrap(); } }
        }
        drop(data);
        buf.unmap();
        frames += 1;
    }
    stdout.flush().unwrap();
    eprintln!("{{\"painter\":\"vello\",\"adapter\":{:?},\"frames\":{frames},\"ops\":{ops},\"paintMs\":{:.2},\"parseMs\":{:.2},\"wallMs\":{:.2}}}",
        adapter.get_info().name, t_paint * 1000.0 / frames.max(1) as f64, t_parse * 1000.0 / frames.max(1) as f64, t0.elapsed().as_secs_f64() * 1000.0 / frames.max(1) as f64);
}
