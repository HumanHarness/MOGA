//! MOGA's frames drawn on the GPU: a prototype of a wgpu backend for the render plan
//! (`docs/decisions/render-graph.md`, `docs/decisions/gpu-engine.md`).
//!
//! The crate has two halves. [`Painter`] turns a [`scene::Frame`] into a Vello scene on the CPU: fonts, text layout and
//! paths. [`Gpu`] draws that scene with wgpu into a texture. Natively the texture is read back to PNG (`moga-gpu`, the
//! binary); in the browser the same crate compiled to Wasm draws into a canvas over WebGPU (`web.rs`).

pub mod scene;
#[cfg(target_arch = "wasm32")]
pub mod web;

use std::sync::Arc;

use parley::fontique::{
    Blob, Collection, CollectionOptions, FontInfoOverride, SourceCache, UnicodeRangeSet,
};
use parley::{
    Alignment, AlignmentOptions, FontContext, FontFamily, FontWeight, LayoutContext, LineHeight,
    PositionedLayoutItem, StyleProperty, TextWrapMode,
};
use scene::{Frame, Item, Place};
use vello::kurbo::{Affine, BezPath, Rect, RoundedRect, Stroke};
use vello::peniko::color::{AlphaColor, Srgb, parse_color};
use vello::peniko::{Brush, Color, Fill, Mix};
use vello::{AaConfig, AaSupport, RenderParams, Renderer, RendererOptions, Scene, wgpu};

/// What a frame costs on the CPU before the GPU sees it: the items drawn and the glyphs laid out.
#[derive(Debug, Default, Clone, Copy)]
pub struct Tally {
    pub items: usize,
    pub glyphs: usize,
}

/// Fonts, text layout and the scene a frame is encoded into. Holds no GPU state, so it runs anywhere (and is what a
/// test of the encoding needs).
pub struct Painter {
    fonts: FontContext,
    layout: LayoutContext<Brush>,
    pub scene: Scene,
}

impl Default for Painter {
    fn default() -> Self {
        Self::new()
    }
}

impl Painter {
    pub fn new() -> Self {
        // only the faces MOGA ships, never the system's: a frame must look the same on every device
        let collection = Collection::new(CollectionOptions {
            shared: false,
            system_fonts: false,
        });
        Self {
            fonts: FontContext {
                collection,
                source_cache: SourceCache::default(),
            },
            layout: LayoutContext::new(),
            scene: Scene::new(),
        }
    }

    /// Adds a face (TTF, OTF or WOFF2), under `family` when given (an @font-face's own name) and only for the code
    /// points in `ranges` when there are any (its unicode-range: a family made of subsets, as a browser composes it).
    /// Answers the families it registered.
    pub fn add_font(
        &mut self,
        bytes: &[u8],
        family: Option<&str>,
        ranges: &[(u32, u32)],
    ) -> Result<Vec<String>, String> {
        let data = if bytes.starts_with(b"wOF2") {
            wuff::decompress_woff2(bytes).map_err(|e| format!("woff2: {e:?}"))?
        } else {
            bytes.to_vec()
        };
        let range =
            (!ranges.is_empty()).then(|| UnicodeRangeSet::new(ranges.iter().map(|&(a, b)| a..=b)));
        let over = FontInfoOverride {
            family_name: family,
            unicode_range: range.as_ref(),
            ..Default::default()
        };
        let families = self
            .fonts
            .collection
            .register_fonts(Blob::new(Arc::new(data)), Some(over));
        Ok(families
            .iter()
            .filter_map(|(id, _)| self.fonts.collection.family_name(*id).map(str::to_owned))
            .collect())
    }

    /// Encodes a frame into `self.scene`, replacing what was there.
    pub fn encode(&mut self, frame: &Frame) -> Tally {
        self.scene.reset();
        let mut tally = Tally::default();
        // the matrices pushed so far, innermost last, and whether each opened a layer to close with it
        let mut stack: Vec<(Affine, bool)> = vec![(Affine::IDENTITY, false)];
        let frame_rect = Rect::new(0.0, 0.0, frame.width, frame.height);
        // everything is drawn inside the frame, as the stage's overflow: hidden draws it
        self.scene
            .push_clip_layer(Fill::NonZero, Affine::IDENTITY, &frame_rect);
        if let Some(c) = frame.ground.as_deref().and_then(color) {
            self.scene
                .fill(Fill::NonZero, Affine::IDENTITY, c, None, &frame_rect);
        }
        for item in &frame.items {
            let parent = stack.last().unwrap().0;
            match item {
                Item::Push {
                    matrix,
                    opacity,
                    clip,
                } => {
                    let m = parent * Affine::new(*matrix);
                    let clip = clip.map(|[w, h]| Rect::new(0.0, 0.0, w, h));
                    // a layer only where it changes something: each one costs the GPU a pass over its tiles
                    let opens = *opacity < 1.0 || clip.is_some();
                    if opens {
                        let (shape, at) = match clip {
                            Some(r) => (r, m),
                            None => (frame_rect, Affine::IDENTITY),
                        };
                        self.scene.push_layer(
                            Fill::NonZero,
                            Mix::Normal,
                            opacity.clamp(0.0, 1.0) as f32,
                            at,
                            &shape,
                        );
                    }
                    stack.push((m, opens));
                }
                Item::Pop => {
                    if stack.len() > 1 && stack.pop().unwrap().1 {
                        self.scene.pop_layer();
                    }
                }
                Item::Box {
                    place,
                    w,
                    h,
                    radius,
                    fill,
                    stroke,
                    stroke_width,
                } => {
                    tally.items += 1;
                    let m = parent * placed(place, *w, *h);
                    self.with_opacity(place.opacity, m, *w, *h, |scene| {
                        let r = radius.min(w / 2.0).min(h / 2.0).max(0.0);
                        if let Some(c) = fill.as_deref().and_then(color) {
                            scene.fill(
                                Fill::NonZero,
                                m,
                                c,
                                None,
                                &RoundedRect::new(0.0, 0.0, *w, *h, r),
                            );
                        }
                        if let Some(c) = stroke.as_deref().and_then(color) {
                            // CSS draws a border inside the box: its centre line is half its width in
                            let s = stroke_width.max(0.0);
                            let k = s / 2.0;
                            let ring = RoundedRect::new(k, k, w - k, h - k, (r - k).max(0.0));
                            scene.stroke(&Stroke::new(s), m, c, None, &ring);
                        }
                    });
                }
                Item::Path {
                    place,
                    w,
                    h,
                    d,
                    fill,
                    stroke,
                    stroke_width,
                } => {
                    tally.items += 1;
                    let Ok(path) = BezPath::from_svg(d) else {
                        continue;
                    };
                    let m = parent * placed(place, *w, *h);
                    self.with_opacity(place.opacity, m, *w, *h, |scene| {
                        if let Some(c) = fill.as_deref().and_then(color) {
                            scene.fill(Fill::NonZero, m, c, None, &path);
                        }
                        if let Some(c) = stroke.as_deref().and_then(color) {
                            let s = Stroke::new(*stroke_width)
                                .with_caps(vello::kurbo::Cap::Round)
                                .with_join(vello::kurbo::Join::Round);
                            scene.stroke(&s, m, c, None, &path);
                        }
                    });
                }
                Item::Text {
                    place,
                    text,
                    family,
                    size,
                    weight,
                    color: c,
                    align,
                    w,
                    wrap,
                    letter_spacing,
                } => {
                    tally.items += 1;
                    let Some(brush) = color(c) else { continue };
                    let size = *size as f32;
                    let mut b = self
                        .layout
                        .ranged_builder(&mut self.fonts, text, 1.0, false);
                    b.push_default(StyleProperty::FontFamily(FontFamily::Source(
                        family.as_str().into(),
                    )));
                    b.push_default(StyleProperty::FontSize(size));
                    b.push_default(StyleProperty::FontWeight(FontWeight::new(*weight as f32)));
                    b.push_default(StyleProperty::LineHeight(LineHeight::FontSizeRelative(
                        1.15,
                    )));
                    // the stage's .layer.text: -0.01em unless the element sets its own (em)
                    b.push_default(StyleProperty::LetterSpacing(
                        letter_spacing.unwrap_or(-0.01) as f32 * size,
                    ));
                    b.push_default(StyleProperty::Brush(Brush::Solid(brush)));
                    if !wrap {
                        b.push_default(StyleProperty::TextWrapMode(TextWrapMode::NoWrap));
                    }
                    let mut layout = b.build(text);
                    let max = if *wrap { w.map(|w| w as f32) } else { None };
                    layout.break_all_lines(max);
                    let alignment = match align.as_deref() {
                        Some("left") | Some("start") => Alignment::Left,
                        Some("right") | Some("end") => Alignment::Right,
                        _ => Alignment::Center,
                    };
                    // a text with a width is a box of that width with its lines aligned in it; one without is as wide
                    // as its longest line
                    let box_w = w.unwrap_or(layout.width() as f64);
                    layout.set_alignment(alignment, AlignmentOptions::default());
                    layout.break_all_lines(Some(if *wrap { box_w as f32 } else { f32::MAX }));
                    let line_shift = |lw: f32| -> f64 {
                        match alignment {
                            Alignment::Left => 0.0,
                            Alignment::Right => box_w - lw as f64,
                            _ => (box_w - lw as f64) / 2.0,
                        }
                    };
                    let box_h = layout.height() as f64;
                    let m = parent * placed(place, box_w, box_h);
                    let scene = &mut self.scene;
                    let opened = place.opacity < 1.0;
                    if opened {
                        scene.push_layer(
                            Fill::NonZero,
                            Mix::Normal,
                            place.opacity.clamp(0.0, 1.0) as f32,
                            Affine::IDENTITY,
                            &frame_rect,
                        );
                    }
                    for line in layout.lines() {
                        // Parley aligns inside the width it broke at; the box's own width decides here
                        let lw = line.metrics().advance;
                        let dx = line_shift(lw)
                            - line
                                .items()
                                .find_map(|i| match i {
                                    PositionedLayoutItem::GlyphRun(g) => Some(g.offset() as f64),
                                    _ => None,
                                })
                                .unwrap_or(0.0);
                        for item in line.items() {
                            let PositionedLayoutItem::GlyphRun(run) = item else {
                                continue;
                            };
                            let r = run.run();
                            let glyphs: Vec<vello::Glyph> = run
                                .positioned_glyphs()
                                .map(|g| vello::Glyph {
                                    id: g.id,
                                    x: g.x,
                                    y: g.y,
                                })
                                .collect();
                            tally.glyphs += glyphs.len();
                            // Blink rounds a face's ascent and descent to whole pixels and floors the half leading
                            // above the line (SimpleFontData, NGLineHeightMetrics), so its baseline sits up to a pixel
                            // from the exact one Parley gives
                            let fm = r.font_metrics();
                            let (a, d, lh) = (
                                fm.ascent.abs() as f64,
                                fm.descent.abs() as f64,
                                1.15 * r.font_size() as f64,
                            );
                            let blink = (a.round()
                                + ((lh - (a.round() + d.round())) / 2.0).floor())
                                - (a + (lh - (a + d)) / 2.0);
                            let coords: Vec<i16> =
                                r.normalized_coords().iter().map(|c| c.to_bits()).collect();
                            scene
                                .draw_glyphs(r.font())
                                .font_size(r.font_size())
                                .transform(m * Affine::translate((dx, blink)))
                                .normalized_coords(&coords)
                                .brush(&run.style().brush)
                                .draw(Fill::NonZero, glyphs.into_iter());
                        }
                    }
                    if opened {
                        scene.pop_layer();
                    }
                }
            }
        }
        // a push left open by a list that ends early still closes
        while stack.len() > 1 {
            if stack.pop().unwrap().1 {
                self.scene.pop_layer();
            }
        }
        self.scene.pop_layer();
        tally
    }

    /// Draws `f` at `opacity` as one picture (CSS opacity groups an element's fill and stroke before fading them).
    fn with_opacity(
        &mut self,
        opacity: f64,
        m: Affine,
        w: f64,
        h: f64,
        f: impl FnOnce(&mut Scene),
    ) {
        if opacity >= 1.0 {
            return f(&mut self.scene);
        }
        if opacity <= 0.0 {
            return;
        }
        // the clip is the box with room for a stroke drawn past it
        let pad = w.max(h);
        self.scene.push_layer(
            Fill::NonZero,
            Mix::Normal,
            opacity as f32,
            m,
            &Rect::new(-pad, -pad, w + pad, h + pad),
        );
        f(&mut self.scene);
        self.scene.pop_layer();
    }
}

/// The stage's `.layer` transform: `translate(x, y) translate(-50%, -50%) rotate() scale()` and the anchor's offset,
/// about the box's centre (CSS's transform-origin), which comes to T(x, y) · R · S · T(−anchor).
pub fn placed(p: &Place, w: f64, h: f64) -> Affine {
    let ax = p.anchor_x.unwrap_or(w / 2.0);
    let ay = p.anchor_y.unwrap_or(h / 2.0);
    Affine::translate((p.x, p.y))
        * Affine::rotate(p.rotate.to_radians())
        * Affine::scale(p.scale)
        * Affine::translate((-ax, -ay))
}

/// A CSS colour (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`, `transparent`, names) in sRGB.
pub fn color(css: &str) -> Option<Color> {
    let c = parse_color(css.trim()).ok()?;
    let c: AlphaColor<Srgb> = c.to_alpha_color();
    Some(c)
}

/// The GPU half: a wgpu device and Vello's renderer, drawing a painter's scene into a texture.
pub struct Gpu {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub renderer: Renderer,
}

impl Gpu {
    pub fn new(device: wgpu::Device, queue: wgpu::Queue) -> Result<Self, String> {
        let renderer = Renderer::new(
            &device,
            RendererOptions {
                use_cpu: false,
                antialiasing_support: AaSupport::area_only(),
                num_init_threads: None,
                pipeline_cache: None,
            },
        )
        .map_err(|e| format!("vello: {e}"))?;
        Ok(Self {
            device,
            queue,
            renderer,
        })
    }

    /// A texture Vello can draw into (storage) and that can be copied out or blitted to a surface.
    pub fn target(&self, width: u32, height: u32) -> wgpu::Texture {
        self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("moga-gpu target"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::STORAGE_BINDING
                | wgpu::TextureUsages::TEXTURE_BINDING
                | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        })
    }

    /// Draws `scene` into `view` (width × height). The frame is transparent where nothing is drawn.
    pub fn draw(
        &mut self,
        scene: &Scene,
        view: &wgpu::TextureView,
        width: u32,
        height: u32,
    ) -> Result<(), String> {
        self.renderer
            .render_to_texture(
                &self.device,
                &self.queue,
                scene,
                view,
                &RenderParams {
                    base_color: Color::TRANSPARENT,
                    width,
                    height,
                    antialiasing_method: AaConfig::Area,
                },
            )
            .map_err(|e| format!("vello: {e}"))
    }
}
