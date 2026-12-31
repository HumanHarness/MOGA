# Patched crates

`wgpu-hal` and `wgpu-core` are the crates.io releases 31.0.1 (MIT OR Apache-2.0, their licences beside them) with four
changes, each a patch of its own here. `wgpu-hal`'s examples and both lockfiles are left out.

- `metal-stopped-command-buffers.patch`: on Metal a queue counts the command buffers the system ended with an error
  (`Queue::stopped_command_buffers`), before it signals the submission they are of. wgpu takes them for finished, so an
  export would encode a picture that was never drawn (#3160). It goes once wgpu reports them itself (gfx-rs/wgpu 9545);
  `gpu::stopped` in `engine/src/gpu.rs` then asks that.
- `vulkan-upload-memory.patch`: on Vulkan a buffer that is written by the CPU and only copied from is made in main memory.
  wgpu asks for memory on the GPU first, which with a resizable BAR is all of the card's, so the frames waiting for upload
  took about 80 MB of video memory for each 4K clip (#3177). D3D12 keeps such buffers in main memory already.
- `vulkan-late-present.patch`: on Vulkan a window whose last present takes over a second gives no picture for that frame
  (`Timeout`), and the image it was given is waited on by the next. wgpu takes this one wait's timeout for a lost device,
  so the window shows nothing from then on (#3205). Only a FIFO window on Windows waits so.
- `core-wait-unlocked.patch`: a thread that waits for the GPU (`Device::poll` with `PollType::Wait`) no longer holds the
  device's snatch lock while it waits, only to clean up after. Presenting and destroying a texture take that lock for
  themselves, so they waited for the GPU too, and once one was queued for it every submission did: with frames written to
  disk, each present took 4.5 ms longer (#3210).

`.cargo/config.toml` puts them in every build. When wgpu moves: apply the patches to the new release. Once a release has
one of the changes, drop that patch; once it has them all, delete this folder and the `[patch]` there.
