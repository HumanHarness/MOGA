//! A push gets a logical target. Siblings at the same depth reuse storage, never a parent's live pixels.
use super::{BlendSpace, Kind, LayerData, Pass, Renderer, WORK, inflate, is_empty};
use std::collections::{HashMap, HashSet};

// WebGPU's portable dynamic uniform alignment. Each binding exposes just one view.
pub(super) const VIEW_STRIDE: u32 = 256;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord, serde::Serialize)]
pub(super) struct Slot {
    depth: usize,
    pub size: [u32; 2],
    scratch: bool,
    /// frame px per texel, past 1: a wide blur's pictures, drawn small ([`Target::small`])
    #[serde(skip_serializing_if = "is_full")]
    pub scale: u32,
}

fn is_full(scale: &u32) -> bool {
    *scale <= 1
}

#[derive(Clone, Copy, Default)]
pub(super) struct Target {
    pub slot: Slot,
    pub blend_space: BlendSpace,
    /// Original small buckets, for the layout budget only. Repeated sizes count once.
    pub batch: Option<[[u32; 2]; 4]>,
    pub area: [f32; 4],
    pub origin: [f32; 2],
    /// a steady element's layer (`layer_cache`): laid down from the texture kept by its name, or drawn into a texture
    /// of its own to keep, never one of the stack's
    pub cached: Option<crate::layer_cache::CachedLayer>,
}

impl Target {
    pub fn frame(w: u32, h: u32) -> Self {
        Self {
            slot: Slot {
                size: [w, h],
                ..Slot::default()
            },
            ..Self::default()
        }
    }

    pub fn pending(depth: usize) -> Self {
        Self {
            slot: Slot {
                depth,
                ..Slot::default()
            },
            ..Self::default()
        }
    }

    fn srgb(&self) -> f32 {
        if self.blend_space == BlendSpace::Srgb {
            1.0
        } else {
            0.0
        }
    }

    pub fn linear(self) -> Self {
        Self {
            area: self.area,
            ..Self::pending(self.slot.depth + 1)
        }
    }

    /// One of the two textures a wide blur runs in, over the same area at one texel per `scale` × `scale` frame px.
    /// Only one blur runs at a time, after its layer's children have been composited, so the two are shared by every
    /// blur at that scale (`which` 0 or 1).
    pub fn small(self, scale: u32, which: usize) -> Self {
        Self {
            slot: Slot {
                depth: which,
                scale,
                ..Slot::default()
            },
            area: self.area,
            blend_space: self.blend_space,
            ..Self::default()
        }
    }

    /// frame px per texel
    pub fn scale(&self) -> u32 {
        self.slot.scale.max(1)
    }

    pub fn scratch(self) -> Self {
        Self {
            slot: Slot {
                scratch: true,
                ..self.slot
            },
            ..self
        }
    }

    // Keep one transparent texel around interior edges. A clamped blur tap or bilinear filter outside the
    // crop then sees transparent black, but a crop reaching the frame edge still extends its last real pixel.
    pub fn crop(&self, frame: [u32; 2]) -> ([f32; 2], [u32; 2]) {
        let mut origin = [0.; 2];
        let mut size = [0; 2];
        let k = self.scale();
        let b = if is_empty(self.area) {
            [0.0; 4]
        } else {
            inflate(self.area, k as f32, k as f32)
        };
        for axis in 0..2 {
            let start = (b[axis] as u32).min(frame[axis]);
            let end = (b[axis + 2] as u32).min(frame[axis]);
            origin[axis] = start as f32;
            // a small texture covers the frame px it is drawn over, a texel for each k
            size[axis] = end
                .saturating_sub(start)
                .div_ceil(k)
                .max(1)
                .next_multiple_of(64 / k.min(64))
                .min(frame[axis].div_ceil(k));
        }
        (origin, size)
    }
}

fn layout(targets: &mut [Target], budget_percent: u32) {
    let frame = targets[0].slot.size;
    // A full-frame sibling (e.g. a backdrop) must not force every small card to clear the frame.
    // A batch spans the gaps between leaves. Budget it separately so that a wider
    // batch cannot tip ordinary layers into sharing the largest size at this depth.
    let class = |target: &Target| {
        let slot = target.slot;
        (
            slot.depth,
            target.batch.is_some(),
            slot.size[0] <= frame[0] / 2 && slot.size[1] <= frame[1] / 2,
        )
    };
    let mut buckets = HashMap::<_, HashSet<[u32; 2]>>::new();
    for t in &mut targets[1..] {
        // a kept layer is where it was drawn, in its own texture
        if t.cached.is_some_and(|h| h.reuse) {
            continue;
        }
        (t.origin, t.slot.size) = t.crop(frame);
        // a blur's small textures are their own sizes: nothing else is drawn at their scale; a layer to keep gets a
        // texture of its own, cropped to it, shared with nothing
        if t.scale() > 1 || t.cached.is_some() {
            continue;
        }
        // Preserve the original decision for every other layer. Dropping a bucket can
        // change the origin of a picture's derivatives or the texture size seen by a filter.
        if let Some(sizes) = t.batch {
            buckets
                .entry((t.slot.depth, false, true))
                .or_default()
                .extend(sizes);
        }
        buckets.entry(class(t)).or_default().insert(t.slot.size);
    }
    // By default each class gets its largest possible extent (half-size or full-size).
    // The native AX experiment can vary this threshold without changing the crops.
    let mut shared = HashMap::new();
    for (key, sizes) in buckets {
        let limit = u64::from(frame[0]) * u64::from(frame[1]) / if key.2 { 4 } else { 1 };
        if sizes
            .iter()
            .map(|[w, h]| u64::from(*w) * u64::from(*h))
            .sum::<u64>()
            > limit * u64::from(budget_percent) / 100
        {
            let mut size = [0; 2];
            for [w, h] in sizes {
                size = [size[0].max(w), size[1].max(h)];
            }
            shared.insert(key, size);
        }
    }
    for t in &mut targets[1..] {
        if t.cached.is_some() {
            continue;
        }
        let k = t.scale();
        if let Some(size) = shared.get(&class(t)).filter(|_| k == 1) {
            t.slot.size = *size;
        }
        for axis in 0..2 {
            let reach = (t.slot.size[axis] * k).min(frame[axis]);
            t.origin[axis] = t.origin[axis].min((frame[axis] - reach) as f32);
        }
        // Only one filter or blur runs at a time, after the children have been composited.
        if t.slot.scratch {
            t.slot.depth = 0;
        }
    }
}

pub(crate) struct Surface {
    pub view: wgpu::TextureView,
    pub read: wgpu::BindGroup,
    pub sampled: wgpu::BindGroup,
}

impl Renderer {
    /// Vary the sharing threshold for a native benchmark, including its unobserved repeat loop.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn set_ax_layout(&mut self, percent: u32) -> Result<(), String> {
        if !(50..=150).contains(&percent) {
            return Err("--ax-layout expects a percentage from 50 to 150".into());
        }
        self.layout_budget_percent = percent;
        Ok(())
    }

    fn surface(&self, [w, h]: [u32; 2]) -> Surface {
        let view = self.texture(w, h, WORK).create_view(&Default::default());
        let texture = || wgpu::BindGroupEntry {
            binding: 0,
            resource: wgpu::BindingResource::TextureView(&view),
        };
        let read = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.group1,
            entries: &[texture()],
        });
        let sampled = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.group2,
            entries: &[
                texture(),
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
            ],
        });
        Surface {
            view,
            read,
            sampled,
        }
    }

    /// Lays the frame's targets out in textures: the stack's, kept layers', and a texture of its own for each steady
    /// layer drawn to keep (answered by target), when the ledger has room for it; one with none is drawn in the stack
    /// like any other layer and not kept.
    pub(super) fn layers_for(
        &mut self,
        targets: &mut [Target],
        passes: &[Pass],
        layers: &mut [LayerData],
    ) -> (Vec<f32>, HashMap<usize, Surface>) {
        layout(targets, self.layout_budget_percent);
        let mut fresh = HashMap::new();
        let mut coming = 0;
        for (i, t) in targets.iter_mut().enumerate() {
            let Some(cached) = t.cached.filter(|h| !h.reuse) else {
                continue;
            };
            let bytes = u64::from(t.slot.size[0]) * u64::from(t.slot.size[1]) * 8;
            if cached.keep && self.layer_cache.room(coming + bytes, self.frame) {
                coming += bytes;
                fresh.insert(i, self.surface(t.slot.size));
            } else {
                t.cached = None;
                self.layer_cache.stats.unkept += 1;
            }
        }
        let live: HashSet<_> = targets
            .iter()
            .filter(|t| t.cached.is_none())
            .map(|t| t.slot)
            .collect();
        self.stack.retain(|slot, _| live.contains(slot));
        if let Some(o) = self.observation.as_deref_mut() {
            o.layers(targets, passes, &live, self.stack.len());
        }
        for slot in live {
            if !self.stack.contains_key(&slot) {
                self.stack.insert(slot, self.surface(slot.size));
            }
        }
        // A backdrop may read an ancestor whose bounds only became known after this draw was recorded.
        for pass in passes {
            for (kind, range) in &pass.draws {
                let (source, mask) = match *kind {
                    Kind::Layer(i, _) | Kind::Blur(i) | Kind::Shrink(i) | Kind::Grow(i) => (i, 0),
                    Kind::Masked(i, m, _) => (i, m),
                    Kind::Blend(i, m, backdrop) => {
                        for j in range.clone() {
                            layers[j as usize].backdrop[..2]
                                .copy_from_slice(&targets[backdrop].origin);
                        }
                        (i, m.unwrap_or(0))
                    }
                    _ => continue,
                };
                let [x, y] = targets[source].origin;
                let [mx, my] = targets[mask].origin;
                for i in range.clone() {
                    let layer = &mut layers[i as usize];
                    layer.origins = [x, y, mx, my];
                    layer.lut[2] = targets[source].srgb();
                    layer.lut[3] = targets[mask].srgb();
                }
            }
        }
        let stride = VIEW_STRIDE as usize / 4;
        let mut views = vec![0.; stride * targets.len()];
        for (v, t) in views.chunks_exact_mut(stride).zip(targets) {
            // in frame px, however many each texel holds
            let k = t.scale();
            v[..2].copy_from_slice(&t.slot.size.map(|n| (n * k) as f32));
            v[2..4].copy_from_slice(&t.origin);
            v[4..20].copy_from_slice(&self.output.uniform(&self.working));
            // OutputColour.out.z: the display view's program start, plus 1 (shaders.wgsl present_colour)
            if let Some(start) = self.view {
                v[6] = (start + 1) as f32;
            }
            v[20] = t.srgb();
            v[21] = k as f32;
            // View.working, after srgb and scale at the next 16-byte boundary
            v[24..48].copy_from_slice(&self.working.uniform());
        }
        (views, fresh)
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;
    use crate::{Painter, gpu::device, protocol, scene::Frame};
    use serde_json::json;

    #[test]
    fn siblings_share_storage_but_keep_their_own_coordinates() {
        let layer = |depth, area| Target {
            area,
            ..Target::pending(depth)
        };
        let near = layer(1, [350., 250., 392., 280.]);
        let mut ts = [
            Target::frame(400, 300),
            near,
            layer(1, [20., 10., 62., 40.]),
            layer(2, near.area),
            near.scratch(),
            layer(1, [395., 280., 400., 300.]),
        ];
        layout(&mut ts, 100);
        assert_eq!(ts[1].slot.size, [64, 64]);
        assert_eq!(ts[1].origin, [336., 236.]);
        assert_eq!(ts[2].origin, [19., 9.]);
        assert_eq!(ts[1].slot, ts[2].slot);
        assert_ne!(ts[1].slot, ts[3].slot);
        assert_ne!(ts[1].slot, ts[4].slot);
        assert_eq!(ts[1].origin, ts[4].origin);
        assert_eq!(ts[5].origin, [336., 236.]);
    }

    #[test]
    fn layout_experiment_changes_sharing_at_the_budget_boundary() {
        let storage = |percent, width| {
            let layer = |w: f32, h: f32| Target {
                area: [20., 20., 20. + w, 20. + h],
                ..Target::pending(1)
            };
            let mut ts = [
                Target::frame(3840, 2160),
                layer(1900., 1000.),
                layer(width, 120.),
                layer(200., 120.),
            ];
            layout(&mut ts, percent);
            ts[3].slot.size
        };
        assert_eq!(storage(100, 570.), [256, 128]);
        assert_eq!(storage(75, 570.), [1920, 1024]);
        assert_eq!(storage(100, 600.), [1920, 1024]);
        assert_eq!(storage(125, 600.), [256, 128]);
    }

    #[test]
    fn batching_preserves_other_siblings_on_both_sides_of_the_budget() {
        let layer = |w: f32, h: f32| Target {
            area: [5., 5., 5. + w, 5. + h],
            ..Target::pending(1)
        };
        for width in [570., 600.] {
            let mut bar = layer(width, 120.);
            bar.area = [3001., 1601., 3001. + width, 1721.];
            let mut separate = [
                Target::frame(3840, 2160),
                layer(1900., 1000.),
                bar,
                layer(200., 120.),
            ];
            let mut together = separate;
            together[3] = Target {
                batch: Some([[256, 128]; 4]),
                ..layer(1390., 120.)
            };
            layout(&mut separate, 100);
            layout(&mut together, 100);
            assert_eq!(together[2].slot, separate[2].slot);
            assert_eq!(together[2].origin, separate[2].origin);
            assert_eq!(together[3].slot.size, [1408, 128]);
        }
    }

    #[test]
    fn the_thirty_cards_share_small_surfaces_including_blur_scratch() {
        let comp = crate::format::compile(include_str!("../../fixture/source/cards.tsx"))
            .comp
            .unwrap();
        let (prims, tally) = Painter::new(false).paint(&comp.frame(0.0));
        assert_eq!(tally.items, 60);
        assert!(prims.missing.is_empty());
        let instance = wgpu::Instance::default();
        let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        gpu.set_layer_batching(false);
        gpu.observe(true);
        assert!(gpu.observation().is_none());
        let target = gpu.target(prims.width, prims.height);
        gpu.draw_target(&prims, &target.create_view(&Default::default()));
        let mut sizes: Vec<_> = gpu.stack.keys().map(|s| s.size).collect();
        sizes.sort();
        // Plain cards, the same shape inside blur, the expanded blur and its scratch, and the frame.
        assert_eq!(
            sizes,
            [[256, 128], [256, 128], [256, 192], [256, 192], [3840, 2160]]
        );
        let o = gpu.observation().unwrap();
        let frame = 3840 * 2160;
        let card = 256 * 128;
        let blur = 256 * 192;
        assert_eq!((o.texture_count, o.allocations, o.reuses), (5, 5, 0));
        assert_eq!(o.texture_bytes, (frame + 2 * card + 2 * blur) * 8);
        assert_eq!(o.passes, 101);
        assert_eq!(o.clear_pixels, 30 * card + 10 * 3 * blur);
        assert_eq!(o.load_pixels, 30 * frame + 10 * blur);
        assert_eq!(o.store_pixels, frame + o.clear_pixels + o.load_pixels);
        let report = serde_json::to_value(o).unwrap();
        assert_eq!(report["clearPixels"], o.clear_pixels);
        let slots = report["slots"].as_array().unwrap();
        assert_eq!(slots.len(), o.texture_count);
        assert!(slots.contains(
            &json!({"depth":0,"scratch":false,"size":[3840,2160],"clears":1,"loads":30})
        ));
        assert!(
            slots.contains(
                &json!({"depth":0,"scratch":true,"size":[256,192],"clears":10,"loads":0})
            )
        );
    }

    #[test]
    fn cropped_layers_match_the_same_drawing_on_full_frame_targets() {
        let instance = wgpu::Instance::default();
        let (_, device, queue) = pollster::block_on(device(&instance, None)).unwrap();
        let mut gpu = Renderer::new(device, queue);
        let mut painter = Painter::new(false);
        let push = json!({"kind":"push","matrix":[1,0,0,1,0,0],"opacity":0.8});
        let end = json!({"kind":"pop"});
        let card =
            |x, y| json!({"kind":"box","place":{"x":x,"y":y},"w":46,"h":32,"fill":"#ff8050"});
        let mut effects = vec![];
        for change in [
            json!({"blur":5,"streak":[37,-21]}),
            json!({"warp":[1,0,-105,0,1,23,0,0,1]}),
            // The right corners are behind the eye. The flat source is still small.
            json!({"warp":[1,0,-204,0,1,-88,-0.01,0,2.35]}),
        ] {
            let mut p = push.clone();
            p.as_object_mut()
                .unwrap()
                .extend(change.as_object().unwrap().clone());
            effects.extend([p, card(220, 110), end.clone()]);
        }
        let items = json!([
            push,card(315,185),end,
            push,card(196,103),
            {"kind":"push","matrix":[1,0,0,1,180,95],"clip":[40,30],"blur":3},
            {"kind":"backdrop"},end,
            {"kind":"push","matrix":[1,0,0,1,0,0],"mask":"inverse"},
            card(201,110),{"kind":"maskEnd"},card(238,127),end,end,
            {"kind":"push","matrix":[1,0,0,1,0,0],"blur":5,"streak":[25,0]},card(318,190),end
        ]);
        effects.extend(items.as_array().unwrap().iter().cloned());
        let mut draw = |full| {
            let mut list = vec![];
            for item in &effects {
                list.push(item.clone());
                if full && (item["kind"] == "push" || item["kind"] == "maskEnd") {
                    // A box with only a zero-width stroke grows the area without painting a pixel.
                    list.push(json!({"kind":"box","place":{"x":0,"y":0},"w":1024,"h":1024,"stroke":"#ffffff","strokeWidth":0}));
                }
            }
            let frame: Frame =
                serde_json::from_value(json!({"width":320,"height":192,"items":list})).unwrap();
            let (_, _, rgba) =
                pollster::block_on(protocol::read(&mut painter, &mut gpu, &frame, None)).unwrap();
            let small = gpu.stack.keys().any(|k| k.size != [320, 192]);
            assert_eq!(small, !full);
            assert!(rgba.chunks_exact(4).any(|p| p[3] > 0));
            rgba
        };
        let cropped = draw(false);
        let full = draw(true);
        for (i, (a, b)) in cropped.iter().zip(full).enumerate() {
            assert!(a.abs_diff(b) <= 1, "byte {i}: {a} vs {b}");
        }
    }
}
