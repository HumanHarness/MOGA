# Patched crates

`wgpu-hal` and `wgpu-core` are the crates.io releases 31.0.1 (MIT OR Apache-2.0, their licences beside them) with one
change: on D3D12 a `PipelineCache` keeps the bytecode of the shaders its pipelines were made with, so a later start does
not run DXC again. wgpu has this for Vulkan only (gfx-rs/wgpu 8526). The change is `dx12-pipeline-cache.patch`;
`wgpu-hal`'s examples and both lockfiles are left out.

`.cargo/config.toml` puts them in every build. When wgpu moves: apply the patch to the new release, or, once a release
has the change, delete this folder and the `[patch]` there.
