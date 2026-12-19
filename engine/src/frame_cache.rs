//! Whole frames a preview drew, kept on the GPU by what they show and drawn again from there
//! (docs/decisions/media.md#frame-cache): a stretch played once plays again at the film's rate however heavy its
//! layers or its clips are.
//!
//! Two keys find a frame:
//!
//! - its place: the composition as it stands ([`identity`]), the film frame and where it is in the view
//!   ([`FrameCache::show_place`]). Found so, nothing is sampled, hashed or painted. A host tells the cache the
//!   composition's identity whenever an edit could change what it draws ([`FrameCache::set_edit`]); an undo, or solo
//!   or hide turned off again, gives back an identity seen before, and its places with it.
//! - its content ([`content_key`]): everything the frame draws, the engine's version and the host's stamp for the
//!   project's files. A frame that does not change (a hold) keeps its key and is kept once; after an edit, a frame it
//!   did not change is found again by its content. Hashing a heavy frame can take longer than drawing it, so a host
//!   playing keeps frames under their place alone ([`FrameCache::place_key`]) and hashes content only paused.
//!
//! Only a frame drawn whole is kept: every clip at its own frame, every picture there, every page at its time
//! ([`FrameCache::draw`]).
//!
//! What it keeps is charged to the memory ledger as [`Class::Later`], up to [`HEADROOM`] short of its budget, so the
//! clips' read-ahead finds room before the cache gives any back. Past that it gives back frames from before the latest
//! edit first, then the one shown last ([`FrameCache::give_way`]): a looping play shows next what it showed longest
//! ago. Once full it keeps what it has rather than let each new frame push out an older
//! one: a looping play longer than the cache otherwise let every frame go just before it came round again, and the
//! second round found none (4K, BEAR-PC). Frames last shown before the latest edit, or of another view size, make room
//! for new ones. Exports never use it: only a preview makes one.

use std::collections::HashMap;
use std::sync::Arc;

mod hash;

use crate::Prims;
use crate::gpu::Renderer;
use crate::memory::{Charge, Class, Ledger};

/// The part of the ledger's budget the cache leaves to the clips' read-ahead: readers count what the cache holds as
/// room and take it before the cache gives it back at the next draw, which took a full cache 56–64 MiB past a 1 GiB
/// budget (BEAR-PC).
pub const HEADROOM: u64 = 8;

/// What a kept frame's content key covers beyond the frame: raise it when the same frame would draw differently.
const KEY_VERSION: &str = "moga-frame-cache-1";

/// Compositions shown before whose places are kept ([`FrameCache::set_edit`]): a run of undos, or solo and hide
/// turned on and off, finds them. Each holds one key per place found (a few dozen bytes a frame).
const PAST_EDITS: usize = 32;

/// The composition as it stands, with what solo and hide leave out: equal for two compositions that draw every frame
/// alike, compiled apart or not (an undo compiles the source again), and different whenever a value, a key, an element
/// or its order differs. It hashes the composition's description (its `Debug`, with the maps read in order of their
/// keys and the caches it fills as it draws left out), once an edit, not each frame.
pub fn identity(comp: &crate::format::Comp, solo: &[String], hidden: &[String]) -> u128 {
    use std::fmt::Write;
    struct To<'a>(&'a mut xxhash_rust::xxh3::Xxh3Default);
    impl Write for To<'_> {
        fn write_str(&mut self, s: &str) -> std::fmt::Result {
            self.0.update(s.as_bytes());
            Ok(())
        }
    }
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    let mut to = To(&mut h);
    let _ = write!(
        to,
        "{KEY_VERSION}\0{}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}\0{:?}",
        env!("CARGO_PKG_VERSION"),
        [comp.width, comp.height, comp.fps, comp.duration],
        (comp.rate.num, comp.rate.den),
        comp.scheme,
        comp.theme,
        comp.background,
        comp.blend_space,
        comp.nodes,
        solo,
        hidden,
        comp.id,
    );
    let mut inputs: Vec<_> = comp.instance_inputs.iter().collect();
    inputs.sort_by(|a, b| a.0.cmp(b.0));
    for (id, props) in inputs {
        let mut props: Vec<_> = props.iter().collect();
        props.sort_by(|a, b| a.0.cmp(b.0));
        let _ = write!(to, "\0{id}{props:?}");
    }
    let mut nested: Vec<_> = comp.nested.iter().collect();
    nested.sort();
    let _ = write!(to, "\0{nested:?}");
    h.digest128()
}

/// A frame's content key: what it draws (`frame`, the composition's frame laid out in the view), the engine that draws
/// it, the host's `stamp` for the project's files and the working space. None when part of the frame does not
/// serialize: such a frame is drawn and never kept, since a key that stopped short would name other frames too.
pub fn content_key(
    frame: &crate::scene::Frame,
    stamp: &str,
    working: &crate::colour::Working,
) -> Option<u128> {
    use serde::Serialize;
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    for part in [KEY_VERSION, env!("CARGO_PKG_VERSION"), stamp] {
        h.update(part.as_bytes());
        h.update(&[0]);
    }
    let mut hasher = hash::Hasher(&mut h);
    working.from_bt709.serialize(&mut hasher).ok()?;
    frame.serialize(&mut hasher).ok()?;
    Some(h.digest128())
}

/// A frame kept: its texture, when it was last shown, in which edit, and what it costs.
struct Kept {
    texture: wgpu::Texture,
    shown: u64,
    edit: u128,
    charge: Charge,
}

/// How a [`FrameCache`] has done since it was made.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct CacheStats {
    /// frames drawn from the cache
    pub hits: u64,
    /// frames painted ([`FrameCache::draw`])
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
    /// content keys by place ([`FrameCache::show_place`]), for the edit they were found in
    places: HashMap<u64, u128>,
    /// the composition as it stands ([`FrameCache::set_edit`]): what decides what each place draws
    edit: u128,
    /// the places of the compositions shown before, by their edit, the latest left last: an undo, or solo or hide
    /// turned off again, finds them as they were
    past: Vec<(u128, HashMap<u64, u128>)>,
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
            places: HashMap::new(),
            edit: 0,
            past: Vec::new(),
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
        self.places.clear();
        self.past.clear();
    }

    /// The composition now stands as `edit` names it ([`identity`]): places found in another one may show
    /// something else, so they are put by, and the places found when the composition last stood so (before an edit
    /// that an undo took back, or a solo turned off again) are found again, with every frame kept under their keys.
    /// Frames not shown in this edit make room for new ones first.
    pub fn set_edit(&mut self, edit: u128) {
        if edit == self.edit {
            return;
        }
        let places = std::mem::take(&mut self.places);
        if !places.is_empty() {
            self.past.retain(|(e, _)| *e != self.edit);
            self.past.push((self.edit, places));
            if self.past.len() > PAST_EDITS {
                self.past.remove(0);
            }
        }
        if let Some(i) = self.past.iter().position(|(e, _)| *e == edit) {
            self.places = self.past.remove(i).1;
        }
        self.edit = edit;
    }

    /// Draws the frame found at `place` into `view` and answers true, or answers false (look it up by its content).
    /// A miss here is not counted: the lookup by content follows.
    pub fn show_place(&mut self, gpu: &mut Renderer, place: u64, view: &wgpu::TextureView) -> bool {
        let Some(&key) = self.places.get(&place) else {
            return false;
        };
        if self.show(gpu, key, None, view) {
            return true;
        }
        self.places.remove(&place);
        false
    }

    /// A key for a frame by its place alone, for a host that cannot spare the time to hash what it draws (playing):
    /// found again at the same place while the composition stands as it does ([`FrameCache::set_edit`]), never by
    /// its content. Hashing a frame of 56,320 stars took
    /// 65 ms against 33 ms to sample it and 46 ms to draw it (BEAR-PC), so the first round of a heavy composition
    /// played at less than half its rate with the content key.
    pub fn place_key(&self, place: u64) -> u128 {
        let mut h = xxhash_rust::xxh3::Xxh3Default::new();
        h.update(b"place\0");
        h.update(&place.to_le_bytes());
        h.update(&self.edit.to_le_bytes());
        h.digest128()
    }

    /// Whether a frame is kept under `key`.
    pub fn holds(&self, key: u128) -> bool {
        self.kept.contains_key(&key)
    }

    /// Whether a frame is found at `place`.
    pub fn holds_place(&self, place: u64) -> bool {
        self.places
            .get(&place)
            .is_some_and(|k| self.kept.contains_key(k))
    }

    /// Draws the frame kept under `key` into `view` and answers true, remembering it at `place`, or answers false
    /// when none is kept (the caller paints it and hands it to [`FrameCache::draw`]).
    pub fn show(
        &mut self,
        gpu: &mut Renderer,
        key: u128,
        place: Option<u64>,
        view: &wgpu::TextureView,
    ) -> bool {
        self.clock += 1;
        let fits = |t: &wgpu::Texture| {
            let v = view.texture();
            t.width() == v.width() && t.height() == v.height() && t.format() == v.format()
        };
        let Some(kept) = self.kept.get_mut(&key).filter(|k| fits(&k.texture)) else {
            return false;
        };
        kept.shown = self.clock;
        kept.edit = self.edit;
        if let Some(place) = place {
            self.places.insert(place, key);
        }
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
        place: Option<u64>,
        prims: &Prims,
        whole: bool,
        view: &wgpu::TextureView,
    ) {
        self.stats.misses += 1;
        let (width, height, format) = {
            let v = view.texture();
            (v.width(), v.height(), v.format())
        };
        let bytes = u64::from(width)
            * u64::from(height)
            * u64::from(format.block_copy_size(None).unwrap_or(4));
        // a frame that will not be kept is drawn straight into the view: through a texture of the cache's, every
        // miss of 16 tracks of 4K in real time (one frame in 2,000 kept) cost about 4 ms more (BEAR-PC)
        if !whole || !self.room(bytes, (width, height, format)) {
            gpu.draw(prims, view);
            return;
        }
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
        // a page late or behind as it drew: not kept
        if gpu.outside_stale + gpu.outside_behind != pages_late {
            self.spare = Some(texture);
            return;
        }
        let charge = self.ledger.charge(Class::Later, bytes);
        self.stats.kept += 1;
        if let Some(place) = place {
            self.places.insert(place, key);
        }
        self.kept.insert(
            key,
            Kept {
                texture,
                shown: self.clock,
                edit: self.edit,
                charge,
            },
        );
    }

    /// Gives back, least recently shown first, until the ledger holds no more than the cache fills it to: the clips'
    /// read-ahead comes first, and finds its [`HEADROOM`] again by the next draw. A host calls it once a frame.
    pub fn give_way(&mut self) {
        let limit = self.limit();
        let edit = self.edit;
        while self.ledger.used() > limit && self.ledger.held(Class::Later) > 0 {
            // frames that will not be shown again as they are first, then the one shown last: a looping play
            // shows next what it showed longest ago, so letting that go first gave back each frame just before it
            // came round again, and the second round of a film found almost none of the first's (BEAR-PC)
            if !self.evict(|k| k.edit != edit, false) && !self.evict(|_| true, true) {
                break;
            }
        }
    }

    /// The most the cache fills the ledger to: [`HEADROOM`] short of its budget.
    fn limit(&self) -> u64 {
        let budget = self.ledger.budget();
        budget - budget / HEADROOM
    }

    /// Makes room for a frame of `bytes` in a view of `size` by letting go of frames that will not be shown again as
    /// they are (last shown before the latest edit, or of another view size), least recently shown first; false when
    /// that does not make enough.
    fn room(&mut self, bytes: u64, size: (u32, u32, wgpu::TextureFormat)) -> bool {
        let limit = self.limit();
        let others = self.ledger.used() - self.ledger.held(Class::Later).min(self.ledger.used());
        if others + bytes > limit {
            return false;
        }
        let edit = self.edit;
        while self.ledger.used() + bytes > limit {
            let stale = |k: &Kept| {
                k.edit != edit
                    || (k.texture.width(), k.texture.height(), k.texture.format()) != size
            };
            if !self.evict(stale, false) {
                return false;
            }
        }
        true
    }

    /// Lets go of the least recently shown frame of those `may` allows, or the most recently shown when `last`;
    /// false when there is none.
    fn evict(&mut self, may: impl Fn(&Kept) -> bool, last: bool) -> bool {
        let candidates = self.kept.iter().filter(|(_, k)| may(k));
        let found = if last {
            candidates.max_by_key(|(_, k)| k.shown)
        } else {
            candidates.min_by_key(|(_, k)| k.shown)
        };
        let Some(&key) = found.map(|(key, _)| key) else {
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
    use super::content_key;
    use super::*;
    use crate::gpu::device;
    use crate::protocol::Copy;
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
        let key = content_key(frame, "", &painter.working).unwrap();
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        let hit = cache.show(gpu, key, None, &view);
        if !hit {
            let (prims, _) = painter.paint(frame);
            let whole = painted_whole(painter, &prims);
            cache.draw(gpu, key, None, &prims, whole, &view);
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
    fn a_full_cache_keeps_what_it_has_until_an_edit_leaves_it_behind() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        // 16 × 8 × 4 bytes a frame: room for two below the headroom
        let each = 16 * 8 * 4;
        let ledger = Arc::new(Ledger::new(2 * each * HEADROOM / (HEADROOM - 1) + 1));
        let mut cache = FrameCache::new(ledger.clone());
        let [a, b, c] = ["#ff0000", "#00ff00", "#0000ff"].map(|c| frame(c, None));
        through(&mut cache, &mut gpu, &mut painter, &a);
        through(&mut cache, &mut gpu, &mut painter, &b);
        // full: a new frame does not push out one that will come round again
        through(&mut cache, &mut gpu, &mut painter, &c);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        assert!(through(&mut cache, &mut gpu, &mut painter, &b).0);
        assert!(!through(&mut cache, &mut gpu, &mut painter, &c).0);
        // after an edit, a shown again is current; b, not shown since, makes room for c
        cache.set_edit(1);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        through(&mut cache, &mut gpu, &mut painter, &c);
        assert!(through(&mut cache, &mut gpu, &mut painter, &c).0);
        assert!(through(&mut cache, &mut gpu, &mut painter, &a).0);
        assert!(!through(&mut cache, &mut gpu, &mut painter, &b).0);
        assert!(ledger.peak() <= ledger.budget());
        // the clips' read-ahead takes what the cache holds: it gives way, the frame shown last first (a looping play
        // comes to it last)
        let ahead = ledger.charge(Class::Ahead, each);
        cache.give_way();
        assert!(ledger.used() <= cache.limit());
        assert_eq!(cache.stats().frames, 1);
        assert!(through(&mut cache, &mut gpu, &mut painter, &c).0);
        drop((ahead, cache));
        assert_eq!(ledger.used(), 0);
    }

    /// A frame found by its place is drawn with nothing hashed; an edit forgets places, and the frame is found again
    /// by its content.
    #[test]
    fn a_place_finds_its_frame_until_an_edit() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let red = frame("#ff0000", None);
        let key = content_key(&red, "", &painter.working).unwrap();
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        assert!(!cache.show_place(&mut gpu, 7, &view));
        assert!(!cache.show(&mut gpu, key, Some(7), &view));
        let (prims, _) = painter.paint(&red);
        cache.draw(&mut gpu, key, Some(7), &prims, true, &view);
        assert!(cache.show_place(&mut gpu, 7, &view));
        cache.set_edit(1);
        assert!(!cache.show_place(&mut gpu, 7, &view));
        assert!(cache.show(&mut gpu, key, Some(7), &view));
        assert!(cache.show_place(&mut gpu, 7, &view));
        let s = cache.stats();
        assert_eq!((s.hits, s.misses), (3, 1));
    }

    /// An undo (or solo turned off again) brings back an edit seen before: its places find their frames again, with
    /// nothing hashed, while the edit between found none of them.
    #[test]
    fn an_undo_finds_its_places_again() {
        let mut gpu = renderer();
        let mut painter = crate::Painter::new(false);
        let mut cache = FrameCache::new(Arc::new(Ledger::new(1 << 20)));
        let target = gpu.target(16, 8);
        let view = target.create_view(&Default::default());
        cache.set_edit(10);
        let (prims, _) = painter.paint(&frame("#ff0000", None));
        cache.draw(&mut gpu, cache.place_key(7), Some(7), &prims, true, &view);
        let before = cache.place_key(7);
        cache.set_edit(11);
        assert!(!cache.show_place(&mut gpu, 7, &view));
        assert_ne!(cache.place_key(7), before);
        let (prims, _) = painter.paint(&frame("#0000ff", None));
        cache.draw(&mut gpu, cache.place_key(7), Some(7), &prims, true, &view);
        cache.set_edit(10);
        assert_eq!(cache.place_key(7), before);
        assert!(cache.show_place(&mut gpu, 7, &view));
        cache.set_edit(11);
        assert!(cache.show_place(&mut gpu, 7, &view));
        assert_eq!(cache.stats().hits, 2);
    }
}

/// The content key covers all a frame draws: two frames get the same key exactly when their whole description is the
/// same. The fixtures draw every kind of item, the stdlib's shapes (`Item::Geometry`, built in Rust) included.
#[cfg(test)]
mod key_tests {
    use super::content_key;
    use crate::colour::Working;

    #[test]
    fn frames_share_a_key_exactly_when_they_draw_the_same() {
        let sources = [
            include_str!("../fixture/source/field.tsx"),
            include_str!("../fixture/source/cards.tsx"),
            include_str!("../fixture/source/layers.tsx"),
            include_str!("../fixture/source/paths.tsx"),
            include_str!("../fixture/source/text-on-path.tsx"),
            include_str!("../fixture/source/blur.tsx"),
            include_str!("../fixture/source/motion-path.tsx"),
            include_str!("../fixture/source/particles.tsx"),
        ];
        let mut by_key = std::collections::HashMap::new();
        let mut geometry = 0;
        for source in sources {
            let comp = crate::format::compile(source).comp.unwrap();
            for k in 0..8 {
                let frame = comp.frame(k as f64 * 0.37);
                let text = format!("{frame:?}");
                geometry += text.matches("Geometry {").count();
                let key = content_key(&frame, "", &Working::BT709).expect("every item keys");
                let same = by_key.entry(key).or_insert_with(|| text.clone());
                assert!(*same == text, "two different frames share a key");
            }
        }
        assert!(geometry > 0, "the fixtures draw no stdlib shape");
        let texts: std::collections::HashSet<_> = by_key.values().collect();
        assert_eq!(texts.len(), by_key.len(), "one frame got two keys");
    }
}

/// An undo compiles the source again: the composition it gives is the one before the edit, identity and all; a value
/// tuned in place, or a solo, is another identity until it is taken off.
#[cfg(test)]
mod identity_tests {
    use super::identity;

    #[test]
    fn a_composition_compiled_again_is_the_same_until_a_value_or_solo_changes() {
        for source in [
            include_str!("../fixture/source/field.tsx"),
            include_str!("../fixture/source/cards.tsx"),
            include_str!("../fixture/source/layers.tsx"),
            include_str!("../fixture/source/text-on-path.tsx"),
            include_str!("../fixture/source/particles.tsx"),
        ] {
            let a = crate::format::compile(source).comp.unwrap();
            let b = crate::format::compile(source).comp.unwrap();
            // drawing fills the composition's caches: they are not what it is
            let _ = b.frame(0.5);
            let none: [String; 0] = [];
            assert_eq!(identity(&a, &none, &none), identity(&b, &none, &none));
            let first = a.nodes[0].id.clone();
            assert_ne!(
                identity(&a, std::slice::from_ref(&first), &none),
                identity(&a, &none, &none)
            );
            assert_ne!(identity(&a, &none, &[first]), identity(&a, &none, &none));
            // every number in turn made one more: each edit that draws a frame differently is another identity
            let digits: Vec<usize> = source
                .match_indices(|c: char| c.is_ascii_digit())
                .map(|(i, _)| i)
                .collect();
            let mut checked = 0;
            for &i in digits.iter().step_by(digits.len() / 12 + 1) {
                let d = source.as_bytes()[i] - b'0';
                let edited = format!("{}{}{}", &source[..i], (d + 1) % 10, &source[i + 1..]);
                let Some(edited) = crate::format::compile(&edited).comp else {
                    continue;
                };
                let draws_else = (0..8).any(|k| {
                    let t = k as f64 * 0.37;
                    format!("{:?}", a.frame(t)) != format!("{:?}", edited.frame(t))
                });
                if draws_else {
                    checked += 1;
                    assert_ne!(identity(&a, &none, &none), identity(&edited, &none, &none));
                }
            }
            assert!(checked > 0, "no edit drew anything else");
        }
    }
}
