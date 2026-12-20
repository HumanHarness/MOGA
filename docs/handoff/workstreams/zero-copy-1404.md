# Handoff: Decoded video stays on the GPU (PR #1404)

- **Repo:** HumanHarness/MOGA
- **Branch:** `claude/project-thread-oz4yrj`, head e9bfd6f2, pushed, based on `feature/wgpu`.
- **PR:** https://github.com/HumanHarness/MOGA/pull/1404. It is ready for review, not merged, and merges into `feature/wgpu`.
- **Issue:** #1403 (part of #1386).

## What is done

- **Windows (D3D12).** Media Foundation's NV12 frames are shared with wgpu's D3D12 device and are no longer copied back to the CPU.
  - Code: `engine/src/media/windows.rs` (`Clip::share`), `engine/src/windows_surface.rs`, `gpu.rs shared_texture`.
  - Vulkan on Windows deliberately keeps the old copy, because the D3D11 shared-handle import reads NV12 wrongly on NVIDIA.
- **Linux (NVIDIA / CUDA).** CUDA copies NVDEC frames into a Vulkan-exported buffer inside video memory.
  - Code: `engine/src/media/libav.rs` (`CudaFrame`, `on_gpu`), `engine/src/linux_surface.rs`, `yuv::convert_buffer`.
- **Also fixed:** the `libav` feature did not compile, because the AVContentLightMetadata and AVMasteringDisplayMetadata structs were missing. They are now declared locally.
- **Off switch:** `MOGA_ZERO_COPY=off` turns the new path off on both platforms.
- **Verification:**
  - Full `pnpm check` passed on e9bfd6f2.
  - BEAR-PC (RTX 3090): the Windows test really ran and passed, and frames are pixel-identical with zero-copy on and off.
  - Dell G15 (RTX 3060): the Linux test really ran and passed. With 4 tracks of 4K, a frame takes 13.2 ms instead of 19.6 ms, export CPU time is 4.4 s instead of 9.6 s, and export fps is unchanged because NVDEC is the limit. The numbers are in the PR body.

## What is left

1. **CI `cef` is red.** It is the known flake #1433, which PR #1439 fixes. It is not caused by this PR, and there is a comment on the PR saying so.
   - After #1439 merges, merge `origin/feature/wgpu` into the branch: `git fetch origin feature/wgpu && git merge --no-edit FETCH_HEAD`.
   - Run `pnpm check` (about 23 minutes; the pre-push hook runs it), push, and confirm CI is green.
   - Merge only with the user's OK. Use merge commits: `gh api -X PUT repos/HumanHarness/MOGA/pulls/1404/merge -f merge_method=merge`.
2. **Windows benchmark (optional, for the PR body).** It has not run yet, because the other session's 4K regression in `D:\code\moga-4k-regression` kept the decoder busy.
   - There is a worktree at `D:\code\moga-zc-1404`, at 935c49c6 with release already built. For an exact match, `git checkout e9bfd6f2` there first; the Linux commit does not change Windows code.
   - Run when the GPU and decoder are idle (check Task Manager > GPU > Video Decode).
   - Make 4K30 H.264 clips with `ffmpeg -f lavfi -i testsrc2=s=3840x2160:r=30:d=10 -c:v libx264 -preset veryfast -pix_fmt yuv420p -colorspace bt709 clipN.mp4`. Make one copy per track.
   - Scenes: 3840×2160 at 30 fps, with 1, 2 and 4 full-frame `<Video>` elements, each playing its own copy.
   - Three configs:
     - (a) DX12 with zero-copy on: `WGPU_BACKEND=dx12`, or however the engine picks the backend; check `gpu.rs device()` and the README.
     - (b) DX12 with `MOGA_ZERO_COPY=off`.
     - (c) Vulkan default, which is the old copy path.
   - For each scene and config, run twice:
     - `moga-gpu --source vN.tsx --json` and take the median ms per frame.
     - `moga-gpu --source vN.tsx --encode out.mp4` and take the fps.
     - Record CPU seconds and GPU / Video Decode % if possible.
   - Add a table to the PR body like the Linux one. Also decide whether Windows should default to DX12; it currently defaults to Vulkan, and DX12 earlier drew cuts about 1 ms slower.
3. **Follow-up, not in this PR.** Linux with Intel or AMD (VA-API) still downloads frames.
   - Zero-copy there means `av_hwframe_map` to DRM PRIME, then a dmabuf import into Vulkan with `VK_EXT_image_drm_format_modifier`.
   - wgpu does not enable that extension, so it needs a device opened through wgpu-hal `open_with_callback`.
4. **Nice to have.** `moga-play` does not report per-clip video lag (shown vs due), so preview gains cannot be measured. Its `readMs` only covers `--baked`.

## Devices

- **BEAR-PC** (Windows, RTX 3090): folder `D:\code`.
- **Dell G15** (Ubuntu, RTX 3060 Laptop, FFmpeg 8.0.1, driver 595): folder `/home/doodlebear/code`. The worktree `/home/doodlebear/code/moga-zc-linux` is at e9bfd6f2. On that machine, cargo is at `~/.cargo/bin`.
- **Local build with libav when the system FFmpeg is older than 8:** build the FFmpeg 8 headers and libs into a prefix, then use `FFMPEG_DIR=<prefix> LD_LIBRARY_PATH=<prefix>/lib cargo test --features libav`.
