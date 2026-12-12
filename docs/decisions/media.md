# Media: decoding, preview and export of video

Date: 2026-12-12 · Status: decoding and the Apple encoder are on the `feature/wgpu` branch; the rest is the plan below

How the engine reads pictures and video, shows them while a person edits, and writes a film out. The engine itself
(scene, painter, passes, effects) is [gpu-engine.md](gpu-engine.md); this document owns the two seams beside it,
`engine/src/media` (decode) and `engine/src/encode` (encode), and how frames cross between them and the GPU. Its
sections there, [Pictures and video](gpu-engine.md#pictures-and-video) and
[Export](gpu-engine.md#export-the-platforms-hardware-encoder), keep the measurements; this document keeps the
decisions, who owns what, and what is left.

## 1. Every platform decodes with its own decoder, behind one seam

<a id="decode-seam"></a>
_Accepted; built for macOS, Windows and the ffmpeg fallback._

A `media::Backend` opens a clip as a `Decoder` that answers frame _i_; nothing else differs per platform. Which frame a
still shows is chosen once, in Rust, from the clip's own frame times (`still_frames`), by the rule ffmpeg's fps filter
uses and `ops/references.ts` (framesOf) gives the stage, so every backend shows the frame a render shows.
`moga-media` (and `engine/media-check.ts` for the fixtures) holds a backend to ffmpeg's stills frame by frame, forward
and shuffled.

| platform      | decoder                                    | state                                                                                                                |
| ------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| macOS, iOS    | AVFoundation, `AVAssetReader` (`apple.rs`) | exact on every fixture; open 13 ms, next frame 0.1–0.4 ms, seek 7–20 ms (M2 Pro)                                     |
| Windows       | Media Foundation (`windows.rs`)            | exact; HEVC and ProRes fall back to ffmpeg when the system has no decoder; open 0.2–1 s, seek 40–100 ms (i5-12600KF) |
| Linux, others | an ffmpeg process per clip (`ffmpeg.rs`)   | exact                                                                                                                |
| Android       | MediaCodec (`android.rs`)                  | stub; mobile is paused                                                                                               |
| the web       | WebCodecs in the page (`web.rs`)           | the page hands frames in (`Media::insert`)                                                                           |

Why not ffmpeg everywhere: a phone cannot start a process, and the platform's decoder writes into GPU-shareable memory
that ffmpeg's pipe never can.

## 2. A decoded frame stays where the decoder wrote it

<a id="zero-copy"></a>
_Accepted; built on Apple._

On Apple a frame is the decoder's own IOSurface-backed BGRA `CVPixelBuffer` (`media::Surface` on `Picture`), and the
renderer samples it as a Metal texture made on that surface (`apple_surface::texture_from_pixel_buffer`, shared with
the encoder): no copy to the CPU and none back. The renderer's texture keeps the `Picture` alive, so the buffer does not
go back to the decoder's pool while the GPU may read it. `Picture::packed` copies the rows out only for what needs bytes
(`moga-media`'s comparison, a device that is not Metal).

Windows is next: Media Foundation's DXGI device manager decodes into D3D11 textures, shared into wgpu's D3D12 device;
the same interop serves the encoder (section 4). Android needs an `AHardwareBuffer` imported into Vulkan through
wgpu-hal, which wgpu 29 has no API for.

## 3. Preview: the engine decodes ahead; the stage keeps its own policy

<a id="preview"></a>
_Proposed._

Today the Studio's preview is the stage page: video layers show ffmpeg's stills while paused and WebCodecs frames while
playing (`runtime/footage.ts`, `runtime/preview-clips.ts`), and the live-or-bake work decides when a stretch is baked.
The engine's own window (`moga-play`) draws a source to the screen with nothing read back.

For the engine's preview to play video, its `Decoder` decodes ahead of the playhead on a thread of its own, a few frames
deep, so a seek on Windows (40–100 ms) does not stall the frame that follows. Which frames are worth starting and when
to give up is the live-or-bake work's policy on the stage side; the engine follows the same rule rather than a second
one. How the engine's window enters the Studio belongs to the engine ([gpu-engine.md](gpu-engine.md)).

## 4. Export: the engine draws, the platform's hardware encoder writes

<a id="export"></a>
_Accepted; built on Apple and the ffmpeg fallback._

`engine/src/encode` turns the engine's frame into NV12 (BT.709 limited) on the GPU and hands the planes to the
platform's encoder: VideoToolbox and AVAssetWriter on Apple with nothing read back, ffmpeg (libx264/libx265) where no
hardware backend exists yet. Measurements and the CRF to Quality mapping are in
[gpu-engine.md](gpu-engine.md#export-the-platforms-hardware-encoder).

`render` (`ops/render.ts`) moves to it project by project: a project the engine draws exactly goes through the engine
and the hardware encoder; anything else keeps today's route (Chromium capture, ffmpeg). The engine draws a project when it converts with `engine/convert.ts` reporting
nothing missing or approximated, and `moga-gpu --source <tsx> --check` passes with no diagnostics and no missing media.
Until projects are TSX themselves, the conversion runs at export time, cached by the project's content hash.

## Ownership

- This work owns `engine/src/media`, `engine/src/encode`, `engine/src/apple_surface.rs`, `engine/src/pictures.wgsl`
  and the picture path in `gpu.rs` (`Kind::Picture`, its textures), `moga-media`, `media-check.ts`,
  `encode-compare.ts`, and `ops/render.ts`'s engine route.
- The engine work owns everything else in `engine/` and how its window enters the Studio.
- The live-or-bake work owns the stage's read-ahead and baked frames (`runtime/preview-frames.ts`,
  `runtime/frame-budget.ts`, `ops/preview-rgba.ts`, `ops/registry/bake*`). Its rule for read-ahead, which the engine
  mirrors: keep a running average of how long one read takes, and while playing start reads only for frames at least
  that far ahead of the playhead; drop reads for frames the playhead has passed.

## Backlog (in order)

1. ~~Zero-copy decode on Apple~~ (section 2).
2. **Sound in export.** AVAssetWriter takes an audio input beside the video, added before writing starts (today the
   video input is made on the first frame, which has to change); the ffmpeg backend takes the mixed track
   (`ops/sound-mix.ts`) as a second input.
3. **`render` through the engine** (section 4), then the CRF to Quality mapping checked on the example films (so far only
   on `film.tsx` and `field.tsx`: 18 → 0.7, 26 → 0.6; Quality is coarse below 0.6).
4. **Decode ahead** (section 3).
5. **Windows hardware encode and zero-copy decode**: NVENC or Media Foundation's encoder on D3D12-shared NV12 textures,
   tested on BEAR-PC; one interop for both directions (section 2).
6. **Hardware first on Linux and Windows decode.** The rule everywhere: the platform's hardware decoder and encoder
   first, software only for what the hardware cannot do. Linux keeps the ffmpeg backend and asks it for hardware,
   frames copied back as NV12 (what WeftCut ships; FilmCraft reads VA-API pictures back too, and neither imports them
   into the GPU yet): VA-API on Intel and AMD, NVDEC on NVIDIA, for 8-bit H.264 and HEVC (Main 10 where the GPU has
   it); AV1, VP9, H.264 High 10 and 4:2:2 stay in software. Encode tries NVENC, then VA-API, then libx264. Lessons from
   both: a decoder that fails mid-clip hands over to software (FilmCraft's `HybridDecoder`); a probe can promise more
   than the driver does, so a failed open retries in software; VA-API copy-back needs libva 2.21 or later; render-node
   numbers change between boots, so enumerate them; a test passes only when it confirms the hardware lane really
   engaged. Media Foundation decodes on the CPU until it is given the GPU's device (DXGI device manager), which comes
   with item 5. Zero-copy on Linux (a dmabuf imported into Vulkan) waits for the same wgpu-hal import Android needs.
7. **Smaller fixes**: the float rounding in `ops/references.ts` framesOf (24 fps footage at 60 fps picks still 122 one
   frame early; the engine adds 1e-9 before rounding), agreed with the time evaluation work first; Media Foundation's
   slow open; mipmaps for footage drawn much smaller than its size; a colour reference for AVFoundation against
   ffmpeg (26–30 dB apart in the worst frames).
8. **Later, with mobile**: MediaCodec decode and encode on Android, the iOS app's use of the Apple backends.
