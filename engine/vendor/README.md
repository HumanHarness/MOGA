# Patched crates

`wgpu-hal` and `wgpu-core` are the crates.io releases 31.0.1 (MIT OR Apache-2.0, their licences beside them) with two
changes, each a patch of its own here. `wgpu-hal`'s examples and both lockfiles are left out.

- `metal-stopped-command-buffers.patch`: on Metal a queue counts the command buffers the system ended with an error
  (`Queue::stopped_command_buffers`), before it signals the submission they are of. wgpu takes them for finished, so an
  export would encode a picture that was never drawn (#3160). It goes once wgpu reports them itself (gfx-rs/wgpu 9545);
  `gpu::stopped` in `engine/src/gpu.rs` then asks that.
- `vulkan-upload-memory.patch`: on Vulkan a buffer that is written by the CPU and only copied from is made in main memory.
  wgpu asks for memory on the GPU first, which with a resizable BAR is all of the card's, so the frames waiting for upload
  took about 80 MB of video memory for each 4K clip (#3177). D3D12 keeps such buffers in main memory already.

`.cargo/config.toml` puts them in every build. When wgpu moves: apply both patches to the new release. Once a release has
one of the changes, drop that patch; once it has both, delete this folder and the `[patch]` there.
