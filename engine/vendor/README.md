# Patched crates

`wgpu-hal` and `wgpu-core` are the crates.io releases 31.0.1 (MIT OR Apache-2.0, their licences beside them) with two
changes, each a patch of its own here. `wgpu-hal`'s examples and both lockfiles are left out.

- `dx12-pipeline-cache.patch`: on D3D12 a `PipelineCache` keeps the bytecode of the shaders its pipelines were made with,
  so a later start does not run DXC again. wgpu has this for Vulkan only (gfx-rs/wgpu 8526).
- `metal-stopped-command-buffers.patch`: on Metal a queue counts the command buffers the system ended with an error
  (`Queue::stopped_command_buffers`), before it signals the submission they are of. wgpu takes them for finished, so an
  export would encode a picture that was never drawn (#3160). It goes once wgpu reports them itself (gfx-rs/wgpu 9545);
  `gpu::stopped` in `engine/src/gpu.rs` then asks that.

`.cargo/config.toml` puts them in every build. When wgpu moves: apply both patches to the new release. Once a release has
one of the changes, drop that patch; once it has both, delete this folder and the `[patch]` there.
