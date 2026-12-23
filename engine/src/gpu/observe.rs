//! Logical work requested by one frame. Driver traffic, padding and elapsed time are outside this count.
use super::{Pass, Renderer, Slot, Target, WORK};
use std::collections::{BTreeMap, HashSet};

/// Passes on the working texture stack, excluding presentation, picture preparation and standalone shaders.
#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub passes: usize,
    /// How many submissions the passes were divided into (`submissions`).
    pub submissions: usize,
    /// Siblings absorbed into earlier passes. Each saves a clear and a return to the parent.
    pub batched_layers: usize,
    /// Offscreen clears only. Loads and stores include the frame itself.
    pub clear_pixels: u64,
    pub load_pixels: u64,
    pub store_pixels: u64,
    /// Live working textures including the frame, each slot counted once even when shared by siblings.
    pub texture_count: usize,
    pub texture_bytes: u64,
    pub allocations: usize,
    pub reuses: usize,
    /// Chains generated this frame and levels drawn, including level zero.
    pub mip_chains: usize,
    pub mip_levels: u64,
    /// Picture draw batches binding a chain, including those kept from earlier frames.
    pub mip_bindings: usize,
    slots: Vec<SlotWork>,
}

#[derive(Clone, Debug, serde::Serialize)]
struct SlotWork {
    #[serde(flatten)]
    slot: Slot,
    clears: usize,
    loads: usize,
}

impl Renderer {
    /// Enable or disable frame observations. Starts empty and defaults to disabled.
    pub fn observe(&mut self, enabled: bool) {
        self.observation = enabled.then(Box::default);
    }

    /// The latest observed draw. No GPU synchronization or readback is needed.
    pub fn observation(&self) -> Option<&Observation> {
        self.observation.as_deref().filter(|o| o.passes != 0)
    }
}

impl Observation {
    pub(super) fn layers(
        &mut self,
        targets: &[Target],
        passes: &[Pass],
        live: &HashSet<Slot>,
        retained: usize,
    ) {
        self.passes = passes.len();
        self.texture_count = live.len();
        self.reuses = retained;
        self.allocations = live.len() - retained;
        let pixels = |slot: Slot| u64::from(slot.size[0]) * u64::from(slot.size[1]);
        let bytes = u64::from(WORK.block_copy_size(None).unwrap());
        let mut slots = BTreeMap::new();
        for &slot in live {
            self.texture_bytes += pixels(slot) * bytes;
            slots.insert(
                slot,
                SlotWork {
                    slot,
                    clears: 0,
                    loads: 0,
                },
            );
        }
        for pass in passes {
            let slot = targets[pass.target].slot;
            // a cached layer drawn to keep has a texture of its own, outside the stack
            let Some(work) = slots
                .get_mut(&slot)
                .filter(|_| targets[pass.target].cached.is_none())
            else {
                continue;
            };
            let area = pixels(slot);
            self.store_pixels += area;
            if pass.clear.is_some() {
                work.clears += 1;
                if pass.target != 0 {
                    self.clear_pixels += area;
                }
            } else {
                work.loads += 1;
                self.load_pixels += area;
            }
        }
        self.slots = slots.into_values().collect();
    }
}
