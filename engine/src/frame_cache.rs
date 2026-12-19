//! Whole frames a preview drew, kept on the GPU by what they show and drawn again from there
//! (docs/decisions/media.md#frame-cache): a stretch played once plays again at the film's rate however heavy its
//! layers or its clips are.
//!
//! A frame is named by [`crate::protocol::frame_hash`], the key the web's baked frames use: everything the frame
//! draws, the engine's version and the host's stamp for the project's files. A frame that does not change (a hold)
//! keeps its key and is kept once; an edit changes only the keys of the frames it changes. Only a frame drawn whole
//! is kept: every clip at its own frame, every picture there, every page at its time ([`FrameCache::draw`]).
//!
//! What it keeps is charged to the memory ledger as [`Class::Later`]: it fills what the clips' read-ahead leaves, and
//! gives it back, least recently shown first, as soon as the ledger is over its budget ([`FrameCache::give_way`]).
//! Exports never use it: only a preview makes one.

use std::collections::HashMap;
use std::sync::Arc;

use crate::Prims;
use crate::gpu::Renderer;
use crate::memory::{Charge, Class, Ledger};

/// A frame kept: its texture, when it was last shown and what it costs.
struct Kept {
    texture: wgpu::Texture,
    shown: u64,
    charge: Charge,
}

/// How a [`FrameCache`] has done since it was made.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CacheStats {
    /// frames drawn from the cache
    pub hits: u64,
    /// frames painted
    pub misses: u64,
    /// frames painted and kept (the rest were not drawn whole, or found no room)
    pub kept: u64,
    /// frames given back to the ledger
    pub evicted: u64,
    /// frames held now, and their bytes
    pub frames: usize,
    pub bytes: u64,
}

pub struct FrameCache {
    ledger: Arc<Ledger>,
    kept: HashMap<u128, Kept>,
    /// a texture painted into and not kept, reused for the next frame of its size and format
    spare: Option<wgpu::Texture>,
    /// counts the frames looked up: when each kept one was last shown
    clock: u64,
    /// the pass that copies a kept frame to a view, by the view's format
    copies: HashMap<wgpu::TextureFormat, wgpu::RenderPipeline>,
    stats: CacheStats,
}

impl FrameCache {
    pub fn new(ledger: Arc<Ledger>) -> Self {
        Self {
            ledger,
            kept: HashMap::new(),
            spare: None,
            clock: 0,
            copies: HashMap::new(),
            stats: CacheStats::default(),
        }
    }

    pub fn stats(&self) -> CacheStats {
        CacheStats {
            frames: self.kept.len(),
            bytes: self.kept.values().map(|k| k.charge.bytes()).sum(),
            ..self.stats
        }
    }

    /// Lets every frame go: the project's files changed under their keys' stamp.
    pub fn clear(&mut self) {
        self.stats.evicted += self.kept.len() as u64;
        self.kept.clear();
    }

    /// Whether a frame is kept under `key`.
    pub fn holds(&self, key: u128) -> bool {
        self.kept.contains_key(&key)
    }

    /// Draws the frame kept under `key` into `view` and answers true, or answers false when none is kept (the caller
    /// paints it and hands it to [`FrameCache::draw`]).
    pub fn show(&mut self, gpu: &mut Renderer, key: u128, view: &wgpu::TextureView) -> bool {
        self.clock += 1;
        let fits = |t: &wgpu::Texture| {
            let v = view.texture();
            t.width() == v.width() && t.height() == v.height() && t.format() == v.format()
        };
        let Some(kept) = self.kept.get_mut(&key).filter(|k| fits(&k.texture)) else {
            self.stats.misses += 1;
            return false;
        };
        kept.shown = self.clock;
        let texture = kept.texture.clone();
        self.stats.hits += 1;
        self.copy(gpu, &texture, view);
        true
    }

    /// Draws `prims` into `view` through a texture of the cache's, and keeps it under `key` when `whole` (nothing the
    /// frame shows was missing or from an earlier frame when it was painted) and every page it drew was at its time.
    pub fn draw(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        prims: &Prims,
        whole: bool,
        view: &wgpu::TextureView,
    ) {
        let (width, height, format) = {
            let v = view.texture();
            (v.width(), v.height(), v.format())
        };
        let texture = match self.spare.take() {
            Some(t) if t.width() == width && t.height() == height && t.format() == format => t,
            _ => gpu.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("moga frame cache"),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT
                    | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }),
        };
        let pages_late = gpu.outside_stale + gpu.outside_behind;
        gpu.draw(prims, &texture.create_view(&Default::default()));
        self.copy(gpu, &texture, view);
        let whole = whole && gpu.outside_stale + gpu.outside_behind == pages_late;
        let bytes = u64::from(width)
            * u64::from(height)
            * u64::from(format.block_copy_size(None).unwrap_or(4));
        if whole && self.room(bytes) {
            let charge = self.ledger.charge(Class::Later, bytes);
            self.stats.kept += 1;
            self.kept.insert(
                key,
                Kept {
                    texture,
                    shown: self.clock,
                    charge,
                },
            );
        } else {
            self.spare = Some(texture);
        }
    }

    /// Gives back, least recently shown first, what the ledger holds past its budget: the clips' read-ahead comes
    /// first. A host calls it once a frame.
    pub fn give_way(&mut self) {
        while self.ledger.over() && self.evict() {}
    }

    /// Makes room for `bytes` more by letting the least recently shown frames go; false when what the classes above
    /// hold leaves none.
    fn room(&mut self, bytes: u64) -> bool {
        let others = self.ledger.used() - self.ledger.held(Class::Later).min(self.ledger.used());
        if others + bytes > self.ledger.budget() {
            return false;
        }
        while self.ledger.used() + bytes > self.ledger.budget() {
            if !self.evict() {
                return false;
            }
        }
        true
    }

    /// Lets the least recently shown frame go; false when none is kept.
    fn evict(&mut self) -> bool {
        let Some(&key) = self
            .kept
            .iter()
            .min_by_key(|(_, k)| k.shown)
            .map(|(key, _)| key)
        else {
            return false;
        };
        self.kept.remove(&key);
        self.stats.evicted += 1;
        true
    }

    /// Copies `texture` into `view` (of its size and format) and submits it.
    fn copy(&mut self, gpu: &Renderer, texture: &wgpu::Texture, view: &wgpu::TextureView) {
        let device = &gpu.device;
        let format = view.texture().format();
        let pipeline = self
            .copies
            .entry(format)
            .or_insert_with(|| copy_pipeline(device, format));
        let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("moga frame cache copy"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(
                    &texture.create_view(&Default::default()),
                ),
            }],
        });
        let mut encoder = device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("moga frame cache copy"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &bind, &[]);
            pass.draw(0..3, 0..1);
        }
        gpu.queue.submit([encoder.finish()]);
    }
}

/// Texel for texel: a kept frame is the view's size and format, so reading and writing it changes nothing (an sRGB
/// format decodes and encodes the same value).
const COPY: &str = "
@group(0) @binding(0) var kept: texture_2d<f32>;

@vertex
fn copy_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
    let xy = vec2<f32>(f32((i << 1u) & 2u), f32(i & 2u));
    return vec4<f32>(xy * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn copy_fs(@builtin(position) at: vec4<f32>) -> @location(0) vec4<f32> {
    return textureLoad(kept, vec2<i32>(at.xy), 0);
}
";

fn copy_pipeline(device: &wgpu::Device, format: wgpu::TextureFormat) -> wgpu::RenderPipeline {
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("moga frame cache copy"),
        source: wgpu::ShaderSource::Wgsl(COPY.into()),
    });
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("moga frame cache copy"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &module,
            entry_point: Some("copy_vs"),
            buffers: &[],
            compilation_options: Default::default(),
        },
        fragment: Some(wgpu::FragmentState {
            module: &module,
            entry_point: Some("copy_fs"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: None,
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        primitive: wgpu::PrimitiveState::default(),
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        multiview_mask: None,
        cache: None,
    })
}

/// Whether the frame last painted drew everything it shows: no picture or clip missing, every clip at its own frame.
/// (Pages are judged as the frame is drawn, [`FrameCache::draw`].)
pub fn painted_whole(painter: &crate::Painter, prims: &Prims) -> bool {
    prims.missing.is_empty()
        && painter.media.as_ref().is_none_or(|m| {
            let t = m.timeliness();
            t.behind == 0 && t.waiting == 0
        })
}

// the GPU tests need a native device
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use crate::gpu::device;
    use crate::protocol::{Copy, frame_hash};
    use crate::scene::Frame;
    use serde_json::json;

    fn renderer() -> Renderer {
        let instance = wgpu::Instance::default();
        let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
        Renderer::new(device, queue)
    }

    fn frame(colour: &str, picture: Option<&str>) -> Frame {
        let mut items =
            vec![json!({"kind":"box","place":{"x":2,"y":2},"w":12,"h":4,"fill":colour})];
        if let Some(src) = picture {
            items.push(json!({"kind":"image","place":{"x":0,"y":0},"w":4,"h":4,"src":src}));
        }
        serde_json::from_value(json!({"width":16,"height":8,"ground":"#203040","items":items}))
            .unwrap()
    }

    /// Draws `frame` through `cache` into a target of its own and reads it back; whether it came from the cache.
    fn through(
        cache: &mut FrameCache,
        gpu: &mut Renderer,
        painter: &mut crate::Painter,
        frame: &Frame,
    ) -> (bool, Vec<u8>) {
        let key = frame_hash(frame, "", &painter.working);
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        let hit = cache.show(gpu, key, &view);
        if !hit {
            let (prims, _) = painter.paint(frame);
            let whole = painted_whole(painter, &prims);
            cache.draw(gpu, key, &prims, whole, &view);
        }
        let mut enc = gpu.device.create_command_encoder(&Default::default());
        let copy = Copy::new(&gpu.device, &mut enc, &[(&target, 4)]);
        gpu.queue.submit([enc.finish()]);
        (hit, pollster::block_on(copy.take(&gpu.device)).unwrap())
    }

    #[test]
    fn a_frame_drawn_again_comes_from_the_cache_as_it_was_drawn() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let (hit, painted) = through(&mut cache, &mut gpu, &mut painter, &red);
        assert!(!hit);
        let (hit, again) = through(&mut cache, &mut gpu, &mut painter, &red);
        assert!(hit);
        assert_eq!(painted, again);
        // another frame is not that one
        let (hit, blue) = through(&mut cache, &mut gpu, &mut painter, &frame("#0000ff", None));
        assert!(!hit);
        assert_ne!(blue, painted);
        assert_eq!(cache.stats().frames, 2);
    }

    #[test]
    fn a_frame_drawn_without_what_it_shows_is_not_kept() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        painter.media = Some(crate::media::Media::new(crate::media::native(), "/"));
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let missing = frame("#ff0000", Some("missing.png"));
        through(&mut cache, &mut gpu, &mut painter, &missing);
        let (hit, _) = through(&mut cache, &mut gpu, &mut painter, &missing);
        assert!(!hit);
        assert_eq!(cache.stats().kept, 0);
    }

    #[test]
    fn past_its_budget_the_frame_shown_longest_ago_goes_first() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        // 16 × 8 × 4 bytes a frame: room for two
        let ledger = Arc::new(Ledger::new(2 * 16 * 8 * 4));
        let mut cache = FrameCache::new(ledger.clone());
        let [a, b, c] = ["#ff0000", "#00ff00", "#0000ff"].map(|c| frame(c, None));
        through(&mut cache, &mut gpu, &mut painter, &a);
        through(&mut cache, &mut gpu, &mut painter, &b);
        // a shown again: b is now the one shown longest ago
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        through(&mut cache, &mut gpu, &mut painter, &c);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        assert!(through(&mut cache, &mut gpu, &mut painter, &c).0);
        assert!(!through(&mut cache, &mut gpu, &mut painter, &b).0);
        assert!(ledger.peak() <= ledger.budget());
        // the clips' read-ahead takes what the cache holds: it gives way
        let ahead = ledger.charge(Class::Ahead, 16 * 8 * 4);
        cache.give_way();
        assert!(!ledger.over());
        assert_eq!(cache.stats().frames, 1);
        drop((ahead, cache));
        assert_eq!(ledger.used(), 0);
    }
}
