---
name: verify-gpu-slots
description: Check that nested wgpu layers, masks and filter or blur passes never overwrite a live texture. Use after changing working texture keys, layer passes, backdrop reads, scratch sharing or the GPU layout budget.
---

# Verify working texture lifetimes

A pass may reuse a sibling's texture once the sibling has been composited. Clearing a texture earlier can erase the parent, the mask or the input to a filter.

## Run

```sh
pnpm verify:gpu-slots
```

Run at the repository root with Node, `rustc` (the checkout's toolchain) and Java on PATH. Set `JAVA` to a Java binary if needed. `formal/tlc.mjs` caches and verifies the SHA-256 of TLC 1.7.4, or uses a jar specified by `TLA2TOOLS`. No GPU, display or wgpu build is needed. CI discovers the model through `formal/gpu-slots/check.mjs`.

Use `pnpm verify:gpu-slots --keep` to retain the temporary model, the Rust probe and `Observed.tla` with the actual slot IDs. Read each result with /statechart using the retained `Slots.tla` and the corresponding config. Read the shortest failing path before changing code.

| Config | Expected outcome |
| --- | --- |
| `Slots.cfg` | `LiveSlotsDistinct` holds. Each live layer including the frame has a different slot. A filter or blur also needs a separate slot until it writes back. |
| `Mask.cfg` | The control opens a mask, then clears that mask's texture to draw its content. The invariant must fail. |
| `Scratch.cfg` | The control opens a layer, then writes a filter or blur into its own input. The invariant must fail. |

Exit zero means all three results matched. A broken negative control means the check itself needs attention. A compiler, Java or TLC failure leaves the property unverified.

## Scope and diagnosis

Last compared with `efa90d9508aae333360171ccad85b3d43373890c`.

- [The probe](../../../formal/gpu-slots/probe.rs) runs the checkout's `Slot` equality and hashing, `Target` constructors and `layout` from [targets.rs](../../../engine/src/gpu/targets.rs), with `inflate` and `is_empty` from [gpu.rs](../../../engine/src/gpu.rs). The runner omits the serde derive and assigns an integer to each distinct key as `Renderer::layers_for` does with surfaces. Compare the first field of a pair (layer) with the second (scratch) and with the frame. Equal integers within one profile mean the same storage.
- [The model](../../../formal/gpu-slots/Slots.tla) follows `Renderer::draw_into` pass order. It keeps the frame and all ancestors across pushes, including those read by a backdrop. A mask stays live while its content is drawn. Pop may use up to two pairs of passes (filter and blur), then composites and releases the layer and any associated mask. Siblings can repeat. Read-only draws leave these lifetimes unchanged.
- The probe uses two 256 × 256 frame layouts. Each depth includes the full frame, a 64 × 64 bucket and either a 128 × 64 or 128 × 128 bucket. These exercise separate and merged small buckets at the default budget. TLC explores choices from each measured layout up to three active depths above the frame, counting mask and content separately. It assumes one surface per key and serial passes. The order is modeled by hand. Other sizes and policies, cross-frame caching, actual pass recording, pixel values and timing remain outside this check.

On a failure in `Slots.cfg`, match stack entries to the numbered slots and replay the pass order against `draw_into`. Confirm that the offending pair really appears in one frame before calling it a renderer bug. Check pixels separately with [GPU frame verification](../../../docs/ax/gpu.md).

When the renderer changes, compare both source files with the sync commit, check the extraction boundaries in `check.mjs` and update the transitions or probe as needed. In an isolated copy, change `Target::scratch` to use `scratch: false`. The normal config must reject a pass reading and writing the same layer. Restore the code and rerun all three configs. Move the sync commit forward only after confirming the model still describes the renderer. Use /maintain-formal-verification-skill to review drift.
