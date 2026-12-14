//! Consecutive opacity layers can share a clear and a return to the parent when no
//! composite quad can see another layer's pixels.
use super::{Kind, Open, Pass, Renderer, Target, is_empty, meet, union};

fn fits(frame: [u32; 2], batch: [f32; 4], next: [f32; 4], pixels: u64) -> Option<[f32; 4]> {
    if !is_empty(meet(batch, next)) {
        return None;
    }
    // Avoid trading pass switches for clearing large, mostly empty spaces between siblings.
    // These are the integer composite bounds, already including the one-texel transparent rim.
    let b = union(batch, next);
    let w = (b[2] - b[0]) as u32;
    let h = (b[3] - b[1]) as u32;
    (w.next_multiple_of(64) <= frame[0] / 2
        && h.next_multiple_of(64) <= frame[1] / 2
        && u64::from(w) * u64::from(h) <= 3 * pixels)
        .then_some(b)
}

impl Renderer {
    /// Compare the default batching path with an independent pass per layer.
    pub fn set_layer_batching(&mut self, enabled: bool) {
        self.layer_batching = enabled;
    }
}

pub(super) struct Batch {
    target: usize,
    opacity: f32,
    bounds: [f32; 4],
    pixels: u64,
    count: usize,
}

/// On success the previous parent pass is open again. The caller appends the new
/// composite with its own LayerData, reading from the returned target.
pub(super) fn join(
    pending: &mut Option<Batch>,
    layer: &Open,
    bounds: [f32; 4],
    parent: usize,
    targets: &mut Vec<Target>,
    passes: &mut Vec<Pass>,
) -> Option<usize> {
    let previous = pending.take();
    // A leaf is still the last target. Backdrops read the parent, and picture_fs
    // uses derivatives whose pixel pairs depend on the origin of the target.
    if !layer.opacity_only
        || layer.target + 1 != targets.len()
        || !passes
            .last()?
            .draws
            .iter()
            .all(|(kind, _)| matches!(kind, Kind::Box | Kind::Path))
    {
        return None;
    }
    let opacity = layer.layer.inv_t[3];
    let pixels = (bounds[2] - bounds[0]) as u64 * (bounds[3] - bounds[1]) as u64;
    if let Some(mut batch) = previous
        && batch.count < 4
        && batch.opacity == opacity
        && let [.., first, composite, _] = passes.as_slice()
        && first.target == batch.target
        && composite.target == parent
        && matches!(composite.draws.as_slice(), [(Kind::Layer(t, 0), _)] if *t == batch.target)
        && let Some(joined) = fits(
            targets[0].slot.size,
            batch.bounds,
            bounds,
            batch.pixels + pixels,
        )
    {
        // The only intervening draw was the batch's composite. Move the new leaf's
        // draws before it, keeping each leaf's internal order and its own quad.
        let leaf = passes.pop().unwrap();
        let first = passes.len() - 2;
        for (kind, range) in leaf.draws {
            passes[first].record(kind, range);
        }
        let leaf = targets.pop().unwrap();
        let frame = targets[0].slot.size;
        let target = &mut targets[batch.target];
        let mut sizes = target.batch.unwrap_or_else(|| [target.crop(frame).1; 4]);
        sizes[batch.count] = leaf.crop(frame).1;
        target.batch = Some(sizes);
        target.area = union(target.area, leaf.area);
        batch.bounds = joined;
        batch.pixels += pixels;
        batch.count += 1;
        let shared = batch.target;
        *pending = Some(batch);
        return Some(shared);
    }
    *pending = Some(Batch {
        target: layer.target,
        opacity,
        bounds,
        pixels,
        count: 1,
    });
    None
}
