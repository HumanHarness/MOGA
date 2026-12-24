//! The layer cache: steady elements' layers, kept on the GPU between frames (#2228).
//!
//! A steady element, one that draws the same at every time it is drawn, comes to the painter as one
//! [`crate::scene::Item::Steady`] (sampled once, `format/steady.rs`). The painter draws it into a layer of its own,
//! laid over the frame plainly, and names the layer by the element's key and everything else its pixels depend on:
//! where the layer sits in the frame (the pushes around it, a preview's view), the frame's size, the working space,
//! the faces texts are drawn with and the host's stamp for the project's files ([`key`]). The renderer keeps the
//! layer's texture by that name ([`Kept`]); while it is kept the painter paints nothing inside the layer and the
//! renderer lays the kept texture down again, so the element is sampled, painted and drawn once for every frame it
//! is drawn in.
//!
//! The layer is the same texture whether it was drawn this frame or before: a frame drawn with kept layers and the
//! same frame drawn afresh are the same pixels. Which elements are steady is decided from the document alone, so an
//! export, which keeps nothing between runs, draws the same layers.
//!
//! What the layers keep is charged to the memory ledger as [`Class::Layers`], below the frame cache: past the budget
//! they give back first, least recently drawn first, and a layer that finds no room is drawn like any other and not
//! kept. Steady elements' sampled items are kept in the same class ([`SteadyRoom`]), so the format crate sizes nothing
//! itself.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};

use crate::memory::{Charge, Class, Ledger, Spare};

/// The layers a renderer keeps, by name: what its painter asks before painting a steady element.
#[derive(Default, Debug)]
pub struct KeptKeys(Mutex<HashSet<u128>>);

impl KeptKeys {
    pub fn has(&self, key: u128) -> bool {
        self.0.lock().is_ok_and(|s| s.contains(&key))
    }

    fn set(&self, key: u128, kept: bool) {
        if let Ok(mut s) = self.0.lock() {
            if kept {
                s.insert(key);
            } else {
                s.remove(&key);
            }
        }
    }
}

/// A steady element's layer as the painter asks for it ([`crate::Op::Push`]).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CachedLayer {
    /// its name ([`key`])
    pub key: u128,
    /// kept by the renderer: nothing inside was painted, the kept texture is laid down
    pub reuse: bool,
    /// everything inside was drawn (no picture missing): a layer that is not is drawn and not kept
    pub keep: bool,
}

/// A cached layer's name: the element's steady key, the frame's size, where the layer sits (`matrix`, the
/// pushes around it), the working space and blend space it is drawn in, and the painter's `stamp` (its faces and the
/// host's stamp for the project's files).
pub fn key(
    steady: u128,
    matrix: kurbo::Affine,
    size: [u32; 2],
    working: &crate::colour::Working,
    blend_space: crate::scene::BlendSpace,
    stamp: u128,
) -> u128 {
    let mut h = xxhash_rust::xxh3::Xxh3Default::new();
    h.update(b"moga-layer-cache-1\0");
    h.update(&steady.to_le_bytes());
    for c in matrix.as_coeffs() {
        h.update(&c.to_bits().to_le_bytes());
    }
    h.update(&size[0].to_le_bytes());
    h.update(&size[1].to_le_bytes());
    for row in working.from_bt709 {
        for c in row {
            h.update(&c.to_bits().to_le_bytes());
        }
    }
    h.update(&[blend_space as u8]);
    h.update(&stamp.to_le_bytes());
    h.digest128()
}

/// A layer kept: its texture, cropped as the frame it was drawn in cropped it, where that crop sits and what was drawn
/// into it, in frame pixels.
pub(crate) struct Kept {
    pub surface: crate::gpu::targets::Surface,
    pub size: [u32; 2],
    pub origin: [f32; 2],
    pub area: [f32; 4],
    /// the frame it was last drawn in
    drawn: u64,
    _charge: Charge,
}

/// How the layer cache has done since the renderer was made.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerStats {
    /// layers laid down from a kept texture
    pub reused: u64,
    /// layers drawn and kept
    pub kept: u64,
    /// steady elements' layers drawn and not kept: something in them missing, or no room
    pub unkept: u64,
    /// layers given back to the ledger
    pub evicted: u64,
    /// layers kept now, and their bytes
    pub layers: usize,
    pub bytes: u64,
}

/// The layers kept, by name.
type Shelf = Mutex<HashMap<u128, Kept>>;

fn open(shelf: &Shelf) -> std::sync::MutexGuard<'_, HashMap<u128, Kept>> {
    shelf.lock().unwrap_or_else(|e| e.into_inner())
}

/// Lets a renderer's kept layers go from another thread, while nothing is painted or drawn with them: a preview in a
/// hidden window draws nothing, and another process may wait for their memory.
pub struct LayerShed {
    kept: Arc<Shelf>,
    keys: Arc<KeptKeys>,
    ledger: Arc<Ledger>,
    spare: Arc<Spare>,
}

impl LayerShed {
    /// As a frame does once drawn: the least recently drawn first, while the ledger holds more than it is filled to, and
    /// never the last frame's, which may be drawn again as it was painted.
    pub fn give_back(&self) {
        let mut kept = open(&self.kept);
        if let Some(last) = kept.values().map(|k| k.drawn).max() {
            shed(&mut kept, &self.keys, &self.ledger, &self.spare, last);
        }
    }
}

/// How many layers went. Those of `frame` stay; the ledger is told what the others left hold.
fn shed(
    kept: &mut HashMap<u128, Kept>,
    keys: &KeptKeys,
    ledger: &Ledger,
    spare: &Spare,
    frame: u64,
) -> u64 {
    let limit = ledger.fills_to();
    let mut gone = 0;
    while ledger.used() > limit {
        let Some(key) = kept
            .iter()
            .filter(|(_, k)| k.drawn != frame)
            .min_by_key(|(_, k)| k.drawn)
            .map(|(key, _)| *key)
        else {
            break;
        };
        kept.remove(&key);
        keys.set(key, false);
        gone += 1;
    }
    let others = kept.values().filter(|k| k.drawn != frame);
    spare.set(others.map(|k| bytes(k.size)).sum());
    gone
}

/// The layers a renderer keeps.
pub(crate) struct Layers {
    kept: Arc<Shelf>,
    pub keys: Arc<KeptKeys>,
    ledger: Arc<Ledger>,
    /// what the layers beside the last frame's hold
    spare: Arc<Spare>,
    /// the room steady elements' items take, handed to the thread that samples by [`crate::Painter::draws_with`]
    pub steady: Arc<SteadyRoom>,
    pub stats: LayerStats,
}

impl Layers {
    pub fn new(ledger: Arc<Ledger>) -> Self {
        Self {
            steady: Arc::new(SteadyRoom(ledger.clone())),
            kept: Arc::default(),
            keys: Arc::default(),
            spare: Arc::new(Spare::new(ledger.clone())),
            ledger,
            stats: LayerStats::default(),
        }
    }

    pub fn set_ledger(&mut self, ledger: Arc<Ledger>) {
        self.clear();
        self.steady = Arc::new(SteadyRoom(ledger.clone()));
        self.spare = Arc::new(Spare::new(ledger.clone()));
        self.ledger = ledger;
    }

    /// What lets these layers go from another thread.
    pub fn shed(&self) -> LayerShed {
        LayerShed {
            kept: self.kept.clone(),
            keys: self.keys.clone(),
            ledger: self.ledger.clone(),
            spare: self.spare.clone(),
        }
    }

    /// The layers kept, held still while a frame is drawn from them.
    pub fn open(&self) -> std::sync::MutexGuard<'_, HashMap<u128, Kept>> {
        open(&self.kept)
    }

    pub fn has(&self, key: u128) -> bool {
        self.open().contains_key(&key)
    }

    /// Marks `key` drawn in `frame`; its kept layer's size, origin and area, if there is one.
    pub fn touch(&mut self, key: u128, frame: u64) -> Option<([u32; 2], [f32; 2], [f32; 4])> {
        let mut kept = open(&self.kept);
        let k = kept.get_mut(&key)?;
        k.drawn = frame;
        self.stats.reused += 1;
        Some((k.size, k.origin, k.area))
    }

    /// Whether a layer of `bytes` would find room in `frame`: what the frame cache and everything above it leave,
    /// counting the layers not drawn in it as room ([`Layers::give_way`] lets them go once it is drawn).
    pub fn room(&self, bytes: u64, frame: u64) -> bool {
        let spare: u64 = self
            .open()
            .values()
            .filter(|k| k.drawn != frame)
            .map(|k| self::bytes(k.size))
            .sum();
        self.ledger.used() + bytes <= self.ledger.fills_to() + spare
    }

    /// Keeps a layer drawn in `frame`.
    pub fn keep(
        &mut self,
        key: u128,
        surface: crate::gpu::targets::Surface,
        size: [u32; 2],
        origin: [f32; 2],
        area: [f32; 4],
        frame: u64,
    ) {
        let charge = self.ledger.charge_texture(Class::Layers, bytes(size));
        self.open().insert(
            key,
            Kept {
                surface,
                size,
                origin,
                area,
                drawn: frame,
                _charge: charge,
            },
        );
        self.keys.set(key, true);
        self.stats.kept += 1;
    }

    /// Gives back, least recently drawn first, while the ledger holds more than the frame cache fills it to; never a
    /// layer drawn in `frame` (it would be drawn again by the next).
    pub fn give_way(&mut self, frame: u64) {
        let mut kept = open(&self.kept);
        self.stats.evicted += shed(&mut kept, &self.keys, &self.ledger, &self.spare, frame);
        self.stats.layers = kept.len();
        self.stats.bytes = self.ledger.held(Class::Layers);
    }

    /// The device had no memory for a frame: the caches of textures, this one and the frame cache's, keep less.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn refused(&self) {
        self.ledger.refused();
    }

    /// Lets go of every kept layer.
    pub fn clear(&mut self) {
        for (key, _) in open(&self.kept).drain() {
            self.keys.set(key, false);
            self.stats.evicted += 1;
        }
        self.spare.set(0);
    }
}

/// What a layer of `size` costs: RGBA16F.
fn bytes(size: [u32; 2]) -> u64 {
    u64::from(size[0]) * u64::from(size[1]) * 8
}

/// The room steady elements' sampled items take in the ledger: the layers' class and limit, so the items give way as
/// the layers do and never take what the frame cache leaves.
pub(crate) struct SteadyRoom(Arc<Ledger>);

impl crate::format::SteadyAccount for SteadyRoom {
    fn take(&self, bytes: u64) -> Option<Box<dyn std::any::Any + Send>> {
        (self.0.used() + bytes <= self.0.fills_to())
            .then(|| Box::new(self.0.charge(Class::Layers, bytes)) as _)
    }

    fn over(&self) -> bool {
        self.0.used() > self.0.fills_to()
    }
}

// the GPU tests need a native device
#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use crate::format::Comp;
    use crate::gpu::{Renderer, device};
    use crate::memory::Ledger;
    use crate::{Painter, protocol};
    use std::sync::Arc;

    fn renderer() -> Renderer {
        let instance = wgpu::Instance::default();
        let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        gpu.set_layer_ledger(Arc::new(Ledger::new(1 << 30)));
        gpu
    }

    fn comp(body: &str) -> Comp {
        let src = format!(
            r###"export default (
  <Composition id="c" width={{160}} height={{96}} fps={{30}} duration={{2}} background="#f6f3ff">
{body}
  </Composition>
);"###
        );
        let out = crate::format::compile(&src);
        out.comp.unwrap_or_else(|| panic!("{:?}", out.diagnostics))
    }

    /// A blurred, faded panel that stays still, and a dot that moves over it.
    const SCENE: &str = r##"
    <Group id="panel" x={70} y={48} opacity={0.8} blur={3}>
      <Rect id="a" w={60} h={40} radius={8} fill="#6750a4" />
      <Ellipse id="b" x={20} w={30} h={30} fill="#f5c26b" />
    </Group>
    <Ellipse id="dot" x={(t) => 20 + 60 * t} y={60} w={16} h={16} fill="#e8453c" />"##;

    fn draw(painter: &mut Painter, gpu: &mut Renderer, c: &Comp, t: f64) -> Vec<u8> {
        let frame = c.frame_lay(t, painter);
        pollster::block_on(protocol::read(painter, gpu, &frame, None))
            .unwrap()
            .2
    }

    #[test]
    fn a_kept_layer_lays_down_the_pixels_it_was_drawn_with() {
        let c = comp(SCENE);
        let (mut painter, mut gpu) = (Painter::new(false), renderer());
        let times = [0.0, 0.25, 0.5, 1.0];
        let kept: Vec<_> = times
            .iter()
            .map(|&t| draw(&mut painter, &mut gpu, &c, t))
            .collect();
        let stats = gpu.layer_stats();
        assert_eq!((stats.kept, stats.reused, stats.layers), (1, 3, 1));
        // each frame drawn afresh, nothing kept from one to the next
        for (&t, kept) in times.iter().zip(&kept) {
            let fresh = draw(&mut Painter::new(false), &mut renderer(), &c, t);
            assert!(fresh == *kept, "t = {t}");
        }
        // the dot moved: the frames differ
        assert!(kept[0] != kept[3]);
    }

    #[test]
    fn a_painter_that_does_not_ask_still_finds_the_layer_kept() {
        let c = comp(SCENE);
        let mut gpu = renderer();
        let asked = draw(&mut Painter::new(false), &mut gpu, &c, 0.0);
        // a painter of its own paints the panel; the renderer lays down its kept layer and draws none of it
        let mut painter = Painter::new(false);
        let frame = c.frame_lay(0.5, &mut painter);
        let (prims, _) = painter.paint(&frame);
        assert!(prims.ops.len() > 4);
        let target = gpu.target(prims.width, prims.height);
        gpu.draw_target(&prims, &target.create_view(&Default::default()));
        assert_eq!(gpu.layer_stats().reused, 1);
        let again = draw(&mut Painter::new(false), &mut renderer(), &c, 0.5);
        assert!(draw(&mut painter, &mut gpu, &c, 0.5) == again);
        assert!(asked != again);
    }

    #[test]
    fn a_layer_with_a_picture_missing_is_drawn_and_not_kept() {
        let c = comp(
            r##"<Group id="g" x={80} y={48}><Image id="p" w={40} h={40} src="media/none.png" /><Rect id="r" w={10} h={10} fill="#000" /></Group>"##,
        );
        let (mut painter, mut gpu) = (Painter::new(false), renderer());
        draw(&mut painter, &mut gpu, &c, 0.0);
        draw(&mut painter, &mut gpu, &c, 0.5);
        let stats = gpu.layer_stats();
        assert_eq!((stats.kept, stats.reused, stats.layers), (0, 0, 0));
        assert_eq!(stats.unkept, 2);
    }

    #[test]
    fn layers_give_way_to_the_frame_cache_and_find_no_room_past_it() {
        let c = comp(SCENE);
        let ledger = Arc::new(Ledger::new(1 << 20));
        let (mut painter, mut gpu) = (Painter::new(false), renderer());
        gpu.set_layer_ledger(ledger.clone());
        draw(&mut painter, &mut gpu, &c, 0.0);
        assert_eq!(gpu.layer_stats().layers, 1);
        assert!(ledger.held(crate::memory::Class::Layers) > 0);
        // the frame cache fills the ledger: what the layers hold is room for it, and the layers let go
        let full = ledger.charge(crate::memory::Class::Later, ledger.budget());
        assert!(
            ledger.room_for(
                crate::memory::Class::Later,
                ledger.held(crate::memory::Class::Layers)
            ) || ledger.below(crate::memory::Class::Later) > 0
        );
        // a layer drawn in the frame before is kept through the next frame; then it gives way
        let other = comp(&SCENE.replace("#6750a4", "#207664"));
        draw(&mut painter, &mut gpu, &other, 0.0);
        draw(&mut painter, &mut gpu, &other, 0.0);
        let stats = gpu.layer_stats();
        assert_eq!(stats.layers, 0);
        assert!(stats.evicted >= 1);
        assert_eq!(ledger.held(crate::memory::Class::Layers), 0);
        drop(full);
        // with room again, it is kept
        draw(&mut painter, &mut gpu, &other, 0.0);
        assert_eq!(gpu.layer_stats().layers, 1);
    }

    /// The Studio's window beside other jobs of the device: whatever its layers and frames hold, and whichever of them
    /// was drawn last, one look at a smaller budget brings it down, to what the last frame is drawn with at most.
    #[test]
    fn large_layers_monkey() {
        use crate::frame_cache::{FrameCache, Place};
        use crate::memory::Class;
        let look = |n: u64| comp(&SCENE.replace("#6750a4", &format!("#6750{n:02x}")));
        let scenes: Vec<_> = (0..4).map(look).collect();
        let (mut painter, mut gpu) = (Painter::new(false), renderer());
        let ledger = Arc::new(Ledger::new(1 << 30));
        gpu.set_layer_ledger(ledger.clone());
        let shed = gpu.layer_shed();
        let mut frames = FrameCache::new(ledger.clone());
        frames.set_edit(1, |_| true);
        let mut seed = 0x2411_u32;
        let mut next = |n: u32| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed >> 16) % n
        };
        let (mut film, mut frames_gave, mut layers_alone) = (0, 0, 0);
        for step in 0..150 {
            for _ in 0..next(4) {
                film += 1;
                let place = Place {
                    at: film,
                    film: film as i64,
                };
                let scene = &scenes[next(4) as usize];
                painter.draws_with(&gpu);
                let frame = scene.frame_lay(0.0, &mut painter);
                let target = gpu.target(160, 96);
                let view = target.create_view(&Default::default());
                let (prims, _) = painter.paint(&frame);
                let key = frames.place_key(place);
                frames.draw(&mut gpu, key, Some(place), &prims, true, &view);
            }
            let held = ledger.held(Class::Later);
            ledger.set_budget(1 + 16 * u64::from(next(1 << 15)));
            shed.give_back();
            frames.give_way();
            let later = ledger.held(Class::Later);
            assert!(
                ledger.used() <= ledger.fills_to() || later == 0,
                "step {step}: {} held of {}, {later} of it frames",
                ledger.used(),
                ledger.fills_to(),
            );
            frames_gave += u32::from(later < held);
            layers_alone += u32::from(ledger.used() > ledger.fills_to());
            ledger.set_budget(1 << 30);
        }
        assert!(
            frames_gave > 0 && layers_alone > 0,
            "{frames_gave} {layers_alone}"
        );
    }
}
