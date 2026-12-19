---
name: verify-gpu-slots
description: Check that nested wgpu layers, masks and filter or blur passes never overwrite a live texture. Use after changing working texture keys, sibling batching, layer passes, backdrop reads, scratch sharing or the GPU layout budget.
---

# Verify working texture lifetimes

Layers in a batch share one texture until the parent composites them. Their pixels must stay disjoint. A later pass can then reuse the texture. Clearing a texture earlier can erase the parent, the mask or the input to a filter.

## Run

```sh
pnpm verify:gpu-slots
```

Run at the repository root with Node, `rustc` (the checkout's toolchain) and Java on PATH. Set `JAVA` to a Java binary if needed. `formal/tlc.mjs` caches and verifies the SHA-256 of TLC 1.7.4, or uses a jar specified by `TLA2TOOLS`. No GPU, display or wgpu build is needed. CI discovers the model through `formal/gpu-slots/check.mjs`.

Use `pnpm verify:gpu-slots --keep` to retain the temporary model, the Rust probe and `Observed.tla` with the measured slot IDs, rectangles and accepted batches. Read each result with /statechart using the retained `Slots.tla` or `Batch.tla` and the corresponding config. Read the shortest failing path before changing code.

| Config | Expected outcome |
| --- | --- |
| `Slots.cfg` | `LiveSlotsDistinct` holds. Each live layer including the frame has a different slot. A filter or blur also needs a separate slot until it writes back. |
| `Mask.cfg` | The control opens a mask, then clears that mask's texture to draw its content. The invariant must fail. |
| `Scratch.cfg` | The control opens a layer, then writes a filter or blur into its own input. The invariant must fail. |
| `Batch.cfg` | `DisjointPixels` holds. All siblings sharing a texture have pairwise disjoint composite bounds. |
| `Overlap.cfg` | The control tests a candidate against only the last sibling. It must allow a third sibling to overwrite the first. |

Exit zero means all five results matched. A broken negative control means the check itself needs attention. A compiler, Java or TLC failure leaves the property unverified.

## Scope and diagnosis

Last compared with `7a5681241f42ff4c7c0b9ccc5bd3d006cbd1a0c3` plus the sibling batching changes for #1483.

- [The probe](../../../formal/gpu-slots/probe.rs) runs the checkout's `Slot` equality and hashing, `Target` constructors and `layout` from [targets.rs](../../../engine/src/gpu/targets.rs), with `inflate` and `is_empty` from [gpu.rs](../../../engine/src/gpu.rs). The runner omits the serde derive and assigns an integer to each distinct key as `Renderer::layers_for` does with surfaces. Compare the first field of a pair (layer) with the second (scratch) and with the frame. Equal integers within one profile mean the same storage.
- [The stack model](../../../formal/gpu-slots/Slots.tla) follows `Renderer::draw_into` pass order. It keeps the frame and all ancestors across pushes, including those read by a backdrop. A mask stays live while its content is drawn. Pop may use up to two pairs of passes (filter and blur), then composites and releases the layer and any associated mask. A batch occupies one stack entry. Siblings can repeat. Read-only draws leave these lifetimes unchanged.
- The probe uses three 256 × 256 frame layouts. Each depth includes the full frame, a 64 × 64 bucket and either a 128 × 64 or 128 × 128 bucket. The last layout marks the 128 × 128 bucket as batched with 64 × 64 original sizes. The model conservatively includes scratch even on a batch, though the renderer only batches leaves without effects. These exercise separate and merged small buckets at the default budget. Layouts with the same key equality relation collapse into one profile. TLC explores choices from each measured layout up to three active depths above the frame, counting mask and content separately. It assumes one surface per key and serial passes. The order is modeled by hand. Other sizes and policies, cross-frame caching, actual pass recording, pixel values and timing remain outside this check. A steady element's layer (`Target::cached`, #2228) is outside it too: `layout` gives it a texture of its own or the kept one, never a stack slot, and the probe builds no such target (check.mjs copies `CachedLayer` from [layer_cache.rs](../../../engine/src/layer_cache.rs) only so `Target` compiles).
- [The batch model](../../../formal/gpu-slots/Batch.tla) follows up to four eligible siblings in one shared texture on a 512 × 512 frame. The probe calls `fits` from [batch.rs](../../../engine/src/gpu/batch.rs) on all ordered pairs of seven 60 × 60 rectangles, then extends each accepted run using the accumulated bounds returned by Rust. Cases include touching edges, one-pixel overlaps and repeats. TLC checks every pair in each accepted run against the original half-open bounds. This assumes eligibility, draw coverage and pass order. Test those separately with the renderer.

On a failure in `Slots.cfg`, match stack entries to the numbered slots and replay the pass order against `draw_into`. Confirm that the offending pair really appears in one frame before calling it a renderer bug. For `Batch.cfg`, look up the indices in `Rectangles` and find which earlier sibling overlaps the newest. Check pixels separately with [GPU frame verification](../../../docs/ax/gpu.md).

When the renderer changes, compare all three source files with the sync commit, check the extraction boundaries in `check.mjs` and update the transitions or probe as needed. In an isolated copy, change `Target::scratch` to use `scratch: false`. The normal config must reject a pass reading and writing the same layer. Restore it, then change `fits` to return only the newest rectangle on success. `Batch.cfg` must reject the resulting overlap. Restore the code and rerun all five configs. Move the sync commit forward only after confirming the model still describes the renderer. Use /maintain-formal-verification-skill to review drift.
