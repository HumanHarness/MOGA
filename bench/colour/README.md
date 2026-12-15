# The engine's speed per colour space

`pnpm bench:colour` (scripts/bench-colour.ts) exports `engine/fixture/source/film.tsx` at 1080p and 4K in each output
space (sRGB, Display P3, PQ, HLG) and codec. It then draws each file as footage into an sRGB film exported as H.264.
It reports frames per second (the median, and the range in brackets, of 3 interleaved runs of 60 frames), the
highest memory of moga-gpu and its encoder process, and the PSNR of the file against the engine's own frame. One JSON
file per machine sits beside this README.

## Results

Export, frames per second:

| case              | Linux, lavapipe (4 vCPU) | Mac mini M2 Pro, VideoToolbox | Windows, BEAR-PC |
| ----------------- | ------------------------ | ----------------------------- | ---------------- |
| 1080p sRGB H.264  | 16.0 (15.5–16.7)         | 170 (170–175)                 | 97.9 (16.1–159)  |
| 1080p sRGB HEVC   | 13.5 (12.8–14.5)         | 171 (165–173)                 | 96.8 (89.4–224)  |
| 1080p sRGB ProRes | 11.3 (10.8–12.0)         | 223 (223–230)                 | 15.5 (8.7–16.1)  |
| 1080p P3 H.264    | 15.1 (13.8–15.3)         | 170 (166–172)                 | 25.6 (6.4–45.0)  |
| 1080p P3 HEVC     | 12.4 (11.8–13.6)         | 168 (165–171)                 | 0.2 (0.1–0.5)    |
| 1080p PQ HEVC     | 7.1 (6.5–8.3)            | 164 (162–171)                 | 138 (73.2–157)   |
| 1080p PQ ProRes   | 7.1 (7.1–7.2)            | 218 (213–221)                 | 15.6 (11.7–16.0) |
| 1080p HLG HEVC    | 10.8 (10.2–11.3)         | 158 (157–158)                 | 79.1 (23.1–104)  |
| 1080p HLG ProRes  | 10.2 (10.0–10.3)         | 216 (214–226)                 | 12.0 (10.5–15.8) |
| 4K sRGB H.264     | 3.9 (3.8–4.1)            | 51.6 (51.6–51.6)              | 58.5 (15.2–63.4) |
| 4K sRGB HEVC      | 3.5 (3.4–3.6)            | 51.2 (50.4–51.8)              | 65.3 (59.0–92.9) |
| 4K sRGB ProRes    | 2.8 (2.6–2.8)            | 138 (136–138)                 | 4.3 (3.6–4.5)    |
| 4K P3 HEVC        | 3.4 (3.1–3.4)            | 51.4 (51.4–51.6)              | 0.1 (0.1–0.1)    |
| 4K PQ HEVC        | 1.7 (1.6–2.1)            | 50.9 (50.7–51.0)              | 32.7 (15.3–57.1) |
| 4K PQ ProRes      | 1.8 (1.7–1.8)            | 131 (128–132)                 | 4.2 (3.9–4.7)    |
| 4K HLG HEVC       | 2.8 (2.8–2.8)            | 48.0 (47.9–48.2)              | 50.6 (35.9–60.9) |

Those files drawn as footage into an sRGB film, frames per second: on the Mac 121–134 at 1080p and 45–47 at 4K, and
on Linux 11.7–15.3 at 1080p and 3.2–4.6 at 4K. The spread across spaces is no wider than across codecs. Every file
decodes 44.8–61.4 dB from the engine's frame. No run failed.

On Windows (BEAR-PC: i5-12600KF, RTX 3090, Windows 11, Media Foundation with the HEVC Video Extension), `auto` picks
NVIDIA's encoder for sRGB, PQ and HLG H.264/HEVC and ffmpeg for ProRes and for every P3 case. Footage draws at 37–51
frames/s for sRGB H.264/HEVC at 1080p and 7.0–26 at 4K, but 7.3–8.4 for 1080p PQ/HLG HEVC, 1.8–2.4 at 4K, and 3.8 / 2.0
for P3 H.264. All 60 runs passed at 45.0–61.3 dB. Outside builds ran for 11 minutes during run 1's 4K cases, which
widens some ranges; the medians are of 3.

## What it shows

- **On Apple hardware the colour space costs next to nothing.** PQ and P3 export within 5% of sRGB. HLG HEVC is the
  slowest, 8% under sRGB at 1080p and 6% at 4K, which is VideoToolbox's HLG path. Footage of every space draws at the
  same speed, tone mapping included. 4K H.264 and HEVC stay at about 51 frames/s whatever the space: the limit is the
  hardware encoder, since ProRes on the same frames runs at 131–138.
- **On lavapipe, PQ exports at about half the speed of sRGB** (1080p HEVC 7.1 against 13.5; 4K 1.7 against 3.5). HLG
  in the same 10-bit HEVC runs at 10.8. So it is not the 10-bit encode but the MaxCLL/MaxFALL measuring pass
  (encode/light.wgsl), a compute pass over every frame that a CPU-emulated GPU pays in full. The Mac pays 4% for it.
- **Wide-gamut footage takes more memory on Linux.** A P3 H.264 drawn as footage peaks at 1.2 GB at 1080p and 3.8 GB at
  4K, against 0.76 and 2.2 GB for the same file in sRGB. A clip that is not sRGB is decoded to 16-bit RGBA (8 bytes a
  pixel) instead of NV12 (1.5), and the decoder reads frames ahead.
- **Memory on the Mac** is 52–79 MB. That is resident memory, which leaves out the GPU's buffers and the IOSurfaces
  the frames sit in, so it is not comparable with Linux, where lavapipe's textures are ordinary process memory.

- **On Windows, Display P3 never gets the hardware encoder.** `auto` falls to libx264 and libx265 for P3, and P3 HEVC
  exports at 0.1–0.2 frames/s (about 10 minutes for 60 frames at 4K), against 97 for sRGB HEVC on NVIDIA's encoder.
  PQ and HLG HEVC use NVIDIA's Main 10 encoder at 33–138 frames/s, so it is the P3 choice, not 10-bit.
- **On Windows, footage that is 10-bit or wide gamut draws 5–10 times slower than sRGB.** Media Foundation hands HDR
  HEVC over as P010, which windows.rs turns into 16-bit RGBA on the CPU: 7–8 frames/s at 1080p, 1.8–2.4 at 4K. P3
  H.264 is slower still (3.8 / 2.0). ProRes footage (decoded by ffmpeg, since Windows has no ProRes decoder) peaks at
  2.9 GB at 4K for P3, PQ and HLG.

## Running it

    cargo build --release --manifest-path engine/Cargo.toml
    pnpm bench:colour [--runs 3] [--frames 60] [--sizes 1080,2160] [--spaces srgb,p3,pq,hlg] [--codecs h264,h265,prores]
                      [--encoder auto|ffmpeg|hardware] [--backend native|ffmpeg|…] [--out <file.json>]

Keep the machine idle while it runs, and note the load before and after. The Mac mini run had a 1-minute load of about
3 to 4 from other work.
