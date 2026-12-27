# Colour: the engine's working colour space

Date: 2026-12-12 · Status: built on the `feature/wgpu` branch for the engine (preview and export); blending defaults
to linear light and can be set per composition (section 3). Terms are in [GLOSSARY.md](../../GLOSSARY.md).

How MOGA's own wgpu engine handles colour from the moment a picture, clip or colour enters a frame to the moment the
frame leaves for a screen, a PNG or a video file. The Chromium route is not changed and will not be: the engine
replaces it, so colour work goes to the engine only. The engine is [gpu-engine.md](gpu-engine.md); decoding and
encoding are [media.md](media.md). Code: `engine/src/colour.rs` (the maths, tested against BT.709, BT.2087 and
BT.2408), `engine/src/colour.wgsl` (the same on the GPU, its matrices written by `colour.rs`), camera Log in
`engine/src/colour/camera.rs` (section 5), the present pass in
`engine/src/shaders.wgsl`, the picture pass in `pictures.wgsl`, the Y′CbCr pass in `encode/nv12.wgsl`.

## 1. One working space: linear light on sRGB's primaries, unbounded

<a id="working-space"></a>
_Accepted; built. A project that chooses an OpenColorIO config composites on its working space's primaries instead
(section 7); everything below holds for every project that does not, which is every project by default._

Every frame is drawn into RGBA16F textures holding **linear light on BT.709 / sRGB primaries (D65), unbounded**
(scRGB): 1.0 is SDR reference white (203 cd/m², BT.2408), a colour outside sRGB has a negative component, a highlight
past reference white is over 1. Premultiplied.

- Why sRGB's primaries and not BT.2020's: a document's colours (CSS, tokens) are sRGB, so they need no conversion and
  today's frames stay bit for bit what they were; macOS EDR (`extendedLinearSRGB`), Windows (scRGB) and Vulkan
  (`EXTENDED_SRGB_LINEAR`) all take exactly this space on a 16-bit float surface, so the preview window needs no pass
  of its own; and the default blend is linear in light, so the primaries it happens in change nothing for normal blending
  (multiply and screen do differ slightly, as in every editor).
- Why unbounded: Display P3 and BT.2020 colours and HDR highlights pass through every layer, blur and blend and are
  only clipped where the output cannot show them.
- Why 1.0 at 203 cd/m²: the graphics white of an HDR film (BT.2408), so titles and UI land where HDR mastering puts
  them, and SDR content needs no scaling.

The working texture holds linear values even when a composition blends in sRGB (section 3). A CSS colour is linearised
on the way in with sRGB's curve mirrored about 0, as CSS Color 4 extends sRGB, so nothing outside [0, 1] is lost.

## 2. In from the source's own tags, out to the target's space at the end

<a id="in-and-out"></a>
_Accepted; built for the ffmpeg and Apple decoders and encoders (run on the Mac mini, 2026-12-14) and the Media
Foundation decoder (BEAR-PC, 2026-12-14, #1285)._

**In.** A picture or clip carries its own colour (`media::Picture::colour`, `colour::Source`): primaries (BT.709,
Display P3, BT.2020) and transfer (sRGB, linear, PQ, HLG), read from its tags (ffprobe's `color_primaries` and
`color_transfer`). An untagged one, or one tagged BT.709, BT.1886 or sRGB, is drawn exactly as before (its values as
sRGB, as browsers show video). Anything else is decoded to 16 bits a channel and converted into the working space on
the GPU as it is sampled: PQ by its EOTF with reference white at 1.0, HLG through BT.2100's OOTF for a 1000 cd/m²
display, P3 and BT.2020 by their matrices. A CSS colour (`color(display-p3 …)`) already arrives as extended sRGB.

**Out.** `Renderer::output` (`colour::Output`) is the space a frame leaves in:

| output            | primaries | transfer          | written as                                                      |
| ----------------- | --------- | ----------------- | --------------------------------------------------------------- |
| `srgb` (default)  | BT.709    | sRGB              | 8-bit: PNGs, the window; video tagged BT.709, as today          |
| `p3`              | P3-D65    | sRGB              | 16-bit PNG (cICP 12/13); video tagged P3-D65, BT.709 TRC/matrix |
| `pq`              | BT.2020   | PQ (ST 2084)      | 16-bit PNG (cICP 9/16); HEVC Main 10 or ProRes, HDR10 metadata  |
| `hlg`             | BT.2020   | HLG (ARIB B67)    | 16-bit PNG (cICP 9/18); HEVC Main 10 or ProRes                  |
| `extended-linear` | BT.709    | linear, unbounded | an RGBA16F window surface (EDR, scRGB), which the system maps   |

What an output cannot show is clipped per channel (gamut) and at its peak (PQ at 10 000 cd/m², HLG at its 1000 cd/m²
display); SDR outputs clip at reference white what is still over it.

<a id="tone-mapping"></a>
**HDR footage in an SDR film is tone mapped (2026-12-13, after the A/B).** A PQ or HLG clip drawn into an `srgb` or
`p3` frame goes through BT.2390's EETF (BT.2408 annex 5) as it is sampled (`tone_map` in `colour.rs` and
`colour.wgsl`): a Hermite roll-off in PQ from the clip's peak (a PQ clip's own MaxCLL, else its mastering display's
peak, read on decode; 1000 cd/m², HDR10's usual mastering display and HLG's display, when it says neither) down to
reference white, applied to the brightest channel with the other two scaled by as much, so a colour
keeps its hue and no channel clips first. Below the knee (88 cd/m²) nothing changes; reference white comes down to
about 150 cd/m² (226 of 255), 400 cd/m² to 250, the peak to white. SDR footage, pictures, text and shapes are never
touched, and nothing is mapped when the output is HDR. BT.2446 method A was the other candidate: its highlights roll
off more softly, but it darkens the whole clip by more than a stop (100 cd/m² grey at 131 of 255 instead of 186), so
footage looks dull beside SDR titles. A MOGA film written as PQ says it peaks at reference white (its MaxCLL, below),
so drawn back into an SDR film it is not changed at all and its whites stay white. The peak rides to the shader in the
fraction of the clip's transfer id (`Source::ids`, `source_peak`). Checked: `engine/colour-check.ts` draws a PQ film
that peaks past 9000 cd/m² into an sRGB frame and compares it with its PQ frame put through the same formula from
that peak (46 dB), and MOGA's PQ film of the sRGB fixture back into an sRGB frame (39 dB, as before tone mapping); the
formula's own tests are in `colour.rs`; the A/B is `tone-map/` in the project files.

**Video (#1402).** The engine stops drawing at the working texture. A video uses the screen's output transform
(`colour.wgsl`, `output_colour`) directly, keeping the premultiplied result over black. Skipping the intermediate
RGB target saves a full-frame write and two reads and preserves fractional RGB values for 10-bit SDR. The shader
averages encoded R′G′B′ for centred chroma, applies the BT.709 matrix (BT.2020 non-constant luminance for HDR) and
limited range, then dithers at the plane's own depth with a fixed pattern (`encode/nv12.wgsl`).

Where both planes support storage writes, one invocation writes a 2×2 block for NV12 (8-bit 4:2:0) or P010
(10-bit 4:2:0), or a horizontal pair for P210 (10-bit 4:2:2), and one CbCr pair (`encode/planes.wgsl`). An
IOSurface that declines writes, or a device without those formats for storage, uses one draw per plane from the
same working texture. WebCodecs gets NV12 through these draws. PNGs and the preview still use the present target.

HDR and ProRes are always 10-bit; `--10bit` makes an SDR HEVC 10-bit; H.264 refuses
HDR. ProRes is 422 HQ in a .mov. PQ files carry HDR10's mastering display (P3-D65, 1000 cd/m², 0.0001 black) and
their content light levels as measured. ffmpeg: libx265 Main 10 with `hdr10=1` and `master-display`, `prores_ks`
profile 3. Apple: VideoToolbox HEVC Main 10 on `x420` buffers, ProRes 422 HQ on `x422`
(the ProRes engine where the chip has one, else Apple's software encoder), the tags set on the session and the pixel
buffers; PQ adds `MasteringDisplayColorVolume` and `ContentLightLevelInfo` (the placeholder below), and HLG turns off
`HDRMetadataInsertionMode`, or VideoToolbox adds Dolby Vision 8.4 (its own RPU and a `dvcC` box) to HLG HEVC.

<a id="content-light"></a>
**Content light levels (MaxCLL, MaxFALL) are measured as the film is drawn (#1283).** With writable storage
planes, the PQ conversion measures each pixel from the encoded RGB values it already computed, before chroma
averaging and dithering (#1481). This saves a second read of the working frame and a second colour transform.
With fragment output the meter reads the working frame separately. Both paths use the same integer reduction
and fold the sum into the film once per frame (`encode/light.wgsl`). They reproduce the previous PQ target's
half-float rounding in registers for measurement alone. On Apple silicon the Metal target truncated positive values to ten fraction
bits, while a half conversion in a register rounds to nearest. Keeping those ten bits preserves the original
measurement. The meter finds each pixel's brightest component in cd/m², the
brightest of them (MaxCLL) and the brightest frame's mean of them (MaxFALL), kept on the GPU and read once at the end.
An encoder writes these at the start (HEVC's content light level SEI before each keyframe and beside the parameter
sets in `hvcC`, and the sample entry's `clli` box), before they are known, so every backend writes a placeholder
(65535, 65535) and `encode::light::stamp` writes the measured levels over it once the file is closed, byte for byte;
the levels are raised by at most 1 cd/m² where their bytes would otherwise need an emulation prevention byte. A file
whose sample entry has no `clli` (ffmpeg's muxer: x265 puts its metadata only in the stream; `prores_ks` writes none)
is given `mdcv` and `clli` boxes there, so ffmpeg's ProRes PQ now carries its mastering display too. Checked by
`engine/colour-check.ts`: a PQ film of a clip rising past 9000 cd/m² under an SDR card says, in its index and its
stream, the levels computed from the engine's own 16-bit frames (HEVC and ProRes, within 1 %), and by `light.rs`'s own
tests. On the Mac mini (`--encoder auto`) the same, 9026/1026 cd/m² on every frame, no placeholder left:
VideoToolbox writes the levels and the mastering display only in the sample entry's boxes (`clli`, `mdcv`), never as
SEI in the HEVC stream, so a player or remux that reads only the stream (to .ts, say) does not see them; x265's files
carry both. Not yet run on Windows.

<a id="alpha"></a>
**A film can be written with its alpha (#2786)**, for laying it over other footage: `transparent: true`, a film with
no background of its own, or one element (`alone`), as VP9 in a WebM or ProRes 4444 in a .mov. MP4 and HDR refuse it.
The frame is drawn with no ground and blended in linear light as always. Colours leave the engine straight, not
premultiplied: the encoder's shader divides by alpha while the values are linear, then writes the transfer curve
(`encode/nv12.wgsl` `straight_fs`), so a half-transparent edge laid over any colour has no dark or light fringe. They go
to ffmpeg as 16-bit RGBA, one plane, on every platform (libvpx-vp9, `prores_aw` profile 4), since no hardware encoder
takes VP9 or alpha here. A crop is cut there too.

**`render` takes it** as `encode.colour`: `sdr` (the default), `p3`, `pq` or `hlg`. Only the engine writes anything
but `sdr`, so such a render is of a TSX composition and never falls back to Chromium: one still in JSON is refused
with the advice to convert the project, a composition the engine cannot draw fails with the reason, and so do a transparent, scaled, `alone` or
translated render. HDR needs `h265` or `prores` (H.264 is 8-bit on every hardware encoder; `p3` may be H.264), never
`vp9`. ProRes goes through the engine route too: 422 HQ, or 4444 with [alpha](#alpha). The web version writes
`sdr` and `p3` in H.264 or H.265, and `pq` and `hlg` in H.265 where the browser really writes 10 bits (HEVC Main 10),
found by encoding one frame (`runtime/engine-export.ts` `writesMain10`), else the render is refused in words there. Its
engine is told the colour and the display view (`deliver` in the protocol) and reads back the same planes, 10-bit ones
as 16-bit integer textures, since WebGPU has no 16-bit normalised ones everywhere. A web HDR10 film has the colour tags
but no mastering display or content light level. Against the desktop's film: `p3` 46 dB with the same tags, a film
through a view 46 dB, a still through it 65 dB (`test/web-engine-draw.test.ts`). No browser tried yet writes 10 bits: on a
Mac mini (macOS 27) Chrome 159 has no Main 10 encoder, and WebKit says it has one but takes no 10-bit frame and writes
8-bit Main. Checked: `el-ch1` and `moga-promo` (`examples/sample`) as `pq` H.265,
`p3` H.264 and `hlg` ProRes come out tagged as the table says, HDR10's mastering display in the HEVC stream, and keep
the tags and SEI through the sound mixed in afterwards; an `sdr` render through the engine is byte-identical to
before.

**The preview window.** `moga-play --hdr` asks for an RGBA16F surface and presents the working space as it is
(`extended-linear`); on macOS the layer is told it holds extended linear sRGB with EDR on, so wide-gamut colours and
HDR highlights show where the display can. Without `--hdr`, or with no such surface, the window is 8-bit sRGB.

Measured (lavapipe, `engine/colour-check.ts`):

- Before blending changed (section 3), every frame was unchanged by this work: 84 PNGs of four fixtures, browser and
  linear blending, and a 60-frame H.264 export were byte-identical to before.
- `film.tsx` drawn as P3, PQ and HLG PNGs and converted back to sRGB with the standards' own formulas lands within
  1.5 levels of 255 of the sRGB frame.
- The P3, PQ, HLG and ProRes files, decoded by ffmpeg with the matrix they are tagged with, match the engine's own
  16-bit PNGs at 46–54 dB (HEVC 8-bit P3 46 dB, H.264 SDR 47 dB): matrix, range and bit packing are right.
- Footage: a PQ clip drawn into an sRGB frame came out at 39 dB against the original before tone mapping (8.9 dB
  before that, when its PQ values were shown as sRGB); HLG 42 dB, P3 45 dB, ProRes PQ 40 dB, SDR 44 dB. Since tone
  mapping, HDR clips are drawn back into a frame of their own kind for this (PQ 52 dB, HLG 49 dB, ProRes PQ 53 dB).

Measured on the Mac mini (M2 Pro, Metal; `engine/colour-check.ts --encoder auto`, 1080p30 `film.tsx`), Apple's encoder
against the ffmpeg encoder on the same machine:

| file     | encoder                    | tags (primaries, transfer, matrix, pix_fmt), side data          | engine's frame | as footage  |
| -------- | -------------------------- | --------------------------------------------------------------- | -------------- | ----------- |
| H.264    | VideoToolbox H.264         | bt709 bt709 bt709 yuv420p                                       | 47.6 (47.4) dB | 46.9 (46.8) |
| P3       | VideoToolbox HEVC Main     | smpte432 bt709 bt709 yuv420p                                    | 45.1 (45.5) dB | 44.0 (44.4) |
| PQ       | VideoToolbox HEVC Main 10  | bt2020 smpte2084 bt2020nc yuv420p10le; mastering display, CLL 0 | 53.0 (52.5) dB | 39.7 (39.4) |
| HLG      | VideoToolbox HEVC Main 10  | bt2020 arib-std-b67 bt2020nc yuv420p10le; none                  | 50.0 (49.7) dB | 42.3 (42.1) |
| PQ .mov  | VideoToolbox ProRes 422 HQ | bt2020 smpte2084 bt2020nc yuv422p10le; mastering display, CLL 0 | 54.3 (54.3) dB | 40.4 (40.4) |
| SDR .mov | VideoToolbox ProRes 422 HQ | bt709 bt709 bt709 yuv422p10le                                   | 59.3 dB        |             |

(ffmpeg's in brackets.) Every file is in the colours it is tagged with; ProRes ran at about 220 frames/s (the M2 Pro has a
ProRes engine), HEVC Main 10 at about 160. Two things were found by running it: drawn back as footage, Apple's files came
out a frame early (35–37 dB), as VideoToolbox times them in whole frames (a time scale of the frame rate) and the ffmpeg
decoder sought to exactly halfway between two frames, which ffmpeg rounds to the earlier one; it now seeks three
quarters of the way. And HLG HEVC carried Dolby Vision 8.4 that nothing asked for (above).

**Real footage.** `engine/footage-check.ts` checks the same on footage that was not made for it: a second of Netflix's
_Sol Levante_ cut from its HDR10 master (ProRes 4444 XQ 12-bit, PQ BT.2020, 1000 cd/m², no light levels) and from its
SDR master (ProRes 422 HQ), and twelve frames of Netflix's _El Fuente_ camera original (4096×2160 10-bit 4:2:0),
both © Netflix under CC BY 4.0, fetched from the published files and pinned by SHA-256, never committed. From them it
makes an HDR10 HEVC that says its measured MaxCLL, an HLG HEVC, a Display P3 H.264, a 10-bit HEVC and a ProRes 422 HQ.
Each is drawn into a frame of its own space against ffmpeg's decode, HDR also into an sRGB frame against the EETF of
that decode from the peak it says, the platform's decoder against ffmpeg's, and the HDR master exported again as PQ
HEVC with the light levels of its frames. Measured (lavapipe; the ffmpeg process and the in-process `libav` backend
give the same figures):

| clip                        | own space | sRGB frame, tone mapped |
| --------------------------- | --------- | ----------------------- |
| HDR10 master ProRes XQ (PQ) | 69.8 dB   | 48.2 dB from 1000 cd/m² |
| HDR10 HEVC, MaxCLL 1059     | 69.6 dB   | 48.4 dB from 1059 cd/m² |
| HLG HEVC                    | 69.3 dB   | 48.0 dB from 1000 cd/m² |
| Display P3 H.264            | 48.4 dB   |                         |
| SDR master ProRes 422 HQ    | 58.7 dB   |                         |
| camera original 10-bit HEVC | 59.1 dB   |                         |
| camera original ProRes 422  | 59.1 dB   |                         |

Exported again, the master's twelve frames say MaxCLL/MaxFALL 1056/918 cd/m², what its frames hold. The master tone
mapped is 26.8 dB from Netflix's own SDR grade of the frame: a colourist's grade, not a formula, so that figure is only
printed. On the Mac mini, AVFoundation lands 50–57 dB from ffmpeg's decode of every clip. On Windows (BEAR-PC, an
RTX 3090) every check passes with the Linux figures (69.8, 69.8, 69.3, 48.2, 58.7, 59.1, 59.1 dB; tone mapped 48.2,
48.3 and 48.0). Media Foundation (with the HEVC Video Extension) lands 50.9 dB from ffmpeg's decode of the HDR10 HEVC, 50.0 of
the HLG, 53.4 of the 10-bit camera HEVC and 48.3 of the P3 H.264. Windows has no ProRes decoder, so ProRes clips go to
ffmpeg there.

Running it found four faults, all fixed:

- AVFoundation drew the ProRes 4444 master 13 dB off: its decoder's own format (`y416`) is not one the engine reads, so
  it was asked for BGRA, which clips PQ into sRGB. A clip that is not sRGB now asks for 16-bit 4:4:4 planes (51 dB).
- The ffmpeg process turned 10-bit and 4:2:2 SDR clips into RGB by swscale's fast path (no accurate rounding, chroma
  not read at full resolution): 38–42 dB on this footage. It now asks for both (59 dB); export speed did not move
  (sol-sdr as footage, five runs a side alternating: 3.1–3.5 frames/s before, 3.15–3.35 after, lavapipe-bound).
- Clips wider than 3840 were decoded at 3840 by the ffmpeg process and `libav` (and the stage's stills), at full size by
  AVFoundation: a DCI 4K camera original came out about 10 dB softer off Apple. The limit is now 4096 everywhere.
- `libav` did not build since the light levels came in (ffmpeg-sys-next has no bindings for those structs; they are
  written out now), and converted every non-NV12 clip by swscale's default limited-range BT.601, shifting BT.709 and
  BT.2020 colours (40–54 dB). It now takes each frame's own matrix and range, as the ffmpeg process does.

## 3. Blending colour space per composition

<a id="blending"></a>
_Accepted 2026-12-18. Supersedes the linear-only decision of 2026-12-13._

Linear light stays the default. It preserves the existing examples and adds light without dark fringes. Recreating
web UI, Lottie animations and After Effects work exposed a mismatch in translucent layers. Half-white over black
gives 187–188 in the engine and 127–128 with browser blending. The Magic UI notification list showed the difference
in its fading cards and shadows. Changing only the composition's blend improved mean RGB SSIM from 0.9399 to
0.9418 across 600 frames (960×1000 crop against the decoded reference video on the same Mac). The cards matched
better at rest, though their entrances scored lower.

`<Composition blend="linear">` and `<Composition blend="srgb">` choose how layers combine. With no attribute a
composition inherits its parent's choice, or uses linear light when drawn alone. A nested composition finishes
its own contents first. Its parent then blends the result as one layer, using the parent's choice. The file owns
the choice so two machines agree. There is no application setting.

In `srgb`, source and destination use the extended sRGB curve for alpha over, multiply, screen, add and the
coverage of shapes and glyphs. The curve acts on straight RGB, mirrored below zero and extended above one.
Alpha stays linear. The GPU accumulates consecutive draws in a premultiplied RGBA16F attachment in that space,
then decodes to linear light for the working texture. It skips `text_coverage` because the glyph already blends
in sRGB. Linear compositions keep the compensation below.

Blur, glow, motion blur and resampling use linear light. The resulting layer blends in the composition's space.
Gradients, grades, source interpretation and output encoding keep their existing rules.
[FilmCraft](https://github.com/storytold/filmcraft/blob/0b5bcb0c69209a7e224a3752d76fe932ae82191e/docs/architecture.md#54-colour-management)
uses working linear light for effects and compositing. [Premiere](https://helpx.adobe.com/premiere/desktop/edit-projects/change-clip-sequence/sequence-settings-reference.html)
offers linear compositing per sequence. [After Effects](https://helpx.adobe.com/after-effects/desktop/adjust-colors/color-management/color-management.html)
distinguishes linear blending from linearizing the entire working space. Its blend setting can also affect motion
blur. MOGA averages motion samples in linear light so the same exposure keeps the same energy in either mode.

What changes against the stage (A/B before text compensation, `ab-field-stars.png`, `ab-blur-text.png`):

- `examples/sample` (el-ch1, el-ch2, el-panel-compare, every 30th frame): 0.00–0.09 levels of 255 apart on average.
- A field of half-transparent stars on navy: 8.3 levels apart on average, 59 at most; the translucent stars are
  brighter.
- Blurred dark text on a light ground: 3.3 on average, 56 at most; the blur spreads as light does.

**Translucent dark layers come out lighter (confirmed 2026-12-13).** Porting the motion components showed a case the
A/B missed. A translucent dark layer over a light ground is lighter in linear light: the subtitle plate (74% black) is
130 instead of the stage's 62, and moga-promo's 22% scrim dims the page to 224 instead of 195. New TSX compositions can select
`srgb`. The existing converter keeps its opacity correction for linear light (below).

<a id="stage-look"></a>
**A project made for the stage keeps its look (2026-12-13).** Blending stays linear, but `engine/convert.ts` raises
the opacity of a dark translucent shape or text, and the alpha of a dark translucent fill, as it converts a stage
project (`engine/stage-look.ts`), so that blended in linear light it lands where the stage's sRGB blend put it. The
opacity is worked out over white (for black, `1 − lin(1 − a)`: a 22 % scrim becomes 43 %), by the colour's luminance,
and mixed with the written one by how dark the colour is (the same lightness range as text below), so light layers
keep theirs. Over other grounds a black layer lands within 2 levels of 255 of the stage over an 80 % grey and 4 over a
60 % one, where it was off by tens. A group's opacity mixes what it holds and is left as written; an opacity that is a
function of time is too. Projects written for the engine never pass through the converter, so they blend as written.
Measured against the stage's own stills (`moga-promo`, every 600th frame, lavapipe): frame 1500, the dialog's scrim,
20.9 dB → 35.0 dB (pixels more than 8 levels apart 62 % → 2.5 %); frame 4500, the translucent pill, 36.1 → 36.7 dB; the
eight other frames unchanged. A card's two soft shadows: 39.5 → 49.3 dB.

**Text keeps its weight in linear light.** Anti-aliased glyph edges blended in linear light make dark text on light thinner and light
text on dark bolder: in the A/B, 14 px dark text kept 82 % of its ink and light text grew to 118 %. So a glyph's edge
coverage `c` is remapped (`text_coverage` in `shaders.wgsl`) to what the browser's sRGB blend would give:
`1 − lin(1 − c)` for dark text, `lin(c)` for light text, mixed by the text colour's own lightness (smoothstep over
0.25–0.75 of its encoded luminance). Dark text on white and light text on black then come out as the browser draws them;
colours between, on whatever ground, land close. This is the luminance-dependent glyph gamma Skia and DirectWrite
apply for the same reason. Ink measured against browser blending (`ab-text-*.png`):

| Text                      | Linear | Linear + compensation |
| ------------------------- | -----: | --------------------: |
| #1a1a1a on white, 14 px   |   82 % |                 104 % |
| #1a1a1a on white, 18 px   |   85 % |                 103 % |
| #777 on white, 18 px      |   93 % |                  96 % |
| red on white, 18 px       |   88 % |                  94 % |
| #f5f5f5 on dark, 14 px    |  118 % |                  97 % |
| light blue on dark, 18 px |  114 % |                  97 % |

Only glyphs in linear compositions receive this compensation.

## 4. Grades in the working space

<a id="grades"></a>
_Accepted; built (2026-12-13, #1282)._

A `<Grade>` (an adjustment element) works on the working space as it is, unbounded: white balance, exposure,
contrast (a power about 18 % grey, mirrored about 0 for a negative channel) and saturation take a highlight past
reference white and a colour outside sRGB through unchanged in kind, where they used to be clipped to [0, 1] first, so
a grade in an HDR film keeps its highlights (a PQ film of HDR footage under a mild grade: capped at 203 cd/m² before,
up to 9 600 after) and an exposure push can make light past white that a blur after it spreads as light. A LUT stays
display-referred: it takes and gives display values in [0, 1], so where it applies a highlight is brought within
white. The grade's opacity still mixes display values (the extended sRGB curve past 1), so within [0, 1] every step is
core/grade.ts's and an SDR film's grades are unchanged: `engine/fixture/source/layers.tsx` byte-identical frame by
frame. The one SDR change is light pushed past white by an exposure grade: `examples/transitions`' light sweep
(+1.1 to +1.8 stops, blurred) is a whiter band in 8 of its 196 sampled frames (at most 19 levels of 255).

## 5. Camera Log: a colour interpretation, decoded in the engine

<a id="camera-log"></a>
_Accepted (2026-12-17, #1811); the curves, gamuts and interpretations are built in `engine/src/colour/camera.rs`, the
GPU decode in `colour.wgsl` and `yuv.rs` (`Planes::codes`), the interpretation handed to every decoder in
`media::Media::interpret` (the protocol's `interpret`, `moga-gpu --interpret`), the `colour` field in
`library/media.json` and the `interpret_media` operation that sets it, and the looks baked for desktop and browser stills
(`camera::cube`, `core/colour-luts/`); import reads camera metadata and the Studio offers a choice per file._

Camera Log footage (S-Log3, V-Log, Canon Log, LogC, Apple Log, D-Log, F-Log) is almost never tagged as what it is: the
files say BT.709 or nothing, so a clip drawn by its tags alone is flat and grey. A **colour interpretation** says what
a file was recorded in when its tags do not: a stable id (`slog3-sgamut3cine`, `logc4-awg4`, `applelog`…) for one Log
curve and one camera gamut, kept with the file. What a clip is drawn as: its interpretation, else its tags, else sRGB.

- **In the engine, not a library.** The ten curves (S-Log3, V-Log, Canon Log 2 and 3, LogC3 at EI 800, LogC4, Apple
  Log, D-Log, F-Log, F-Log2) and nine camera gamuts (S-Gamut3, S-Gamut3.Cine, V-Gamut, Cinema Gamut, ARRI Wide Gamut 3
  and 4, Apple Wide Gamut, D-Gamut, F-Gamut C; Apple Log and F-Log are on BT.2020) are a few lines each from the
  makers' white papers, so they are `Transfer` and `Primaries` values like the others, converted by the same code on
  the CPU and the GPU, with no OpenColorIO at run time and nothing more in the Wasm build. Every gamut is D65,
  Canon's Cinema Gamut too (the ACES configs' "D55" names the illuminant its input transform was made for), so no
  chromatic adaptation is needed.
- **Checked against OpenColorIO.** The pure-Rust `ocio` crate (a port of OpenColorIO, BSD-3-Clause) is a
  dev-dependency, pinned (`=0.3.1`), never in a build MOGA ships: `cargo test` decodes all 1024 codes of each curve with
  its ACES studio config (ACES 2.0) and ours, within 0.1 % (0.2 % for Apple Log, which it runs through a half-float
  table), and builds each gamut's matrix to ACES from the primaries here with OpenColorIO's own code to land on the
  config's matrix within 2e-6, so every primary is the config's to the digit. F-Log, F-Log2 and F-Log2 C, which the
  config lacks, are checked against Fujifilm's code values (reflection 0, 18 % and 90 % to codes 95, 470, 705 and 95,
  400, 570). On ARRI's own reference frames ("Helen & John", ALEXA 35 LogC4 and ALEXA Mini LF LogC3 TIFFs against the
  ACES EXRs ARRI made of them), the decode lands within 0.3 % of ARRI's on average per channel; single pixels scatter
  by about 2 % because ARRI rendered the two files separately.
  On two Sony XAVC originals in S-Log3 / S-Gamut3.Cine (2026-12-24, whole frames, 1920 × 1080 and 4096 × 2160), the
  frame drawn into sRGB is 0.37 of 255 from OpenColorIO's decode with the same roll-off on average, 1.2 at the 95th
  percentile, most of it where chroma is interpolated; a thumbnail is 0.32 from the frame (#2519).
- **Two code scales.** Sony, Panasonic, ARRI, DJI and Fujifilm state their curves on `code / 1023` (S-Log3's grey at
  code 420); Canon and Apple on the video-range signal `(code − 64) / 876`, their "IRE" (Canon Log 3's grey at 34.3 %).
  The functions take `code / 1023` for all and convert, so a Log picture's texture holds the code itself: the
  Y′CbCr pass reads its planes as code values (`Planes::codes`, set from the picture's colour by `Planes::reading`),
  Y′ from code 0 to 1023 whatever the range and chroma's span widened by as much, so nothing a limited-range clip
  records under black or over white is cut off as a range expansion would. The shaders' curves (`camera_decode`) and
  gamut matrices are written from the Rust ones (`camera::wgsl`, `colour::wgsl`), and a GPU test draws every
  interpretation against the CPU's conversion within 1.5 of 255. A conversion to RGB before the engine (swscale,
  a browser's RGBA) would expand the range and cut it off, so a Log clip reaches the renderer as its decoder's own
  planes: each backend is told the interpretation when it opens the clip (`Backend::open_clip`). The ffmpeg process
  and libav hand its planes in the file's range and sampling, at 16 bits a sample when it is deeper than 8 (`p016le`,
  `p216le`, `p416le`) and at 8 when it is not (`nv12`, `nv16`, `nv24`: swscale widens 8-bit 4:2:0 by repeating its
  bits, v·257, which read in steps of 256 put chroma half a code off centre and tinted every grey), Media Foundation its P010 or NV12 (a Log clip it gives none of goes to ffmpeg), AVFoundation its Y′CbCr
  (BT.709 when untagged), and the web driver copies the `VideoFrame`'s planes at their own depth, range and sampling
  (`runtime/engine-media.ts`, the protocol's `frame` with `ycbcr`). An H.264 proxy keeps a full-range source's range
  (ffmpeg squeezed it into limited range, code 1000 back as 923), so a proxy reads the same codes as its source;
  ProRes and DNxHR proxies are limited range by their encoders, so a full-range Log clip's codes are squeezed there.
  The Y′CbCr matrix stays the file's own (cameras record their gamuts with BT.709's, Fujifilm's F-Log on BT.2020
  included), BT.709 when untagged, never one implied by the interpretation's primaries. Sony's XAVC in MXF reads
  as untagged, though its H.264 stream says BT.709 (#2669).
- **Scene light as the working space's light.** A Log curve decodes to scene-linear light with an 18 % grey card at
  0.18, taken as it is: grey at 0.18 of reference white, a 90 % reflector about at it. In an SDR film the highlights
  then roll off with the HDR footage's BT.2390 EETF (section 2) from `LOG_PEAK`, 4000 cd/m² (FilmCraft's); an HDR
  film keeps them. The A/B against real footage (2026-12-17, frames shrunk to 1024 wide) did not pin it down. The
  brightest 0.1 % of the footage decodes to 180–1900 cd/m² (ARRI's reference frames 234–240, the ALEXA 35 and Mini LF
  camera files 210 and 936, DJI's X9 and Ronin 4D 447–1908, the GH6's V-Log 180–665), far under the top codes (LogC4
  95 000, Canon Log 2 30 000, LogC3 11 000, S-Log3 7800, Apple Log 5300, F-Log 1500), so no single clip's peak is the
  curve's. Against the makers' own SDR renders of the same frames, the highlights (their brighter half) are closest
  from 8000–16 000 cd/m² for ARRI's Rec.709 (13.6 and 9.7 of 255 off at 8000, 23.3 and 19.3 at 4000) but from 1000
  for DJI's (2.9 off, 16.0 at 4000): the renders carry each maker's own tone curve, which is a look, not the decode.
  4000 sits between and stays. Through the middle tones the decode is about 0.1 (encoded) brighter than either
  maker's render, whose S-curve darkens the shadows; that contrast is what a person adds with a `<Grade>` or the
  maker's LUT. No contrast curve is added: the look a maker's own LUT gives is a `<Grade>` on top, now working on
  the clip's full range rather than on a clipped display value.
- **Not an ACES view by default.** Only a Log or HDR clip is converted, clip by clip; the film is not put through an
  ACES output transform, which would wash out brand colours and bring pure-white text to about 0.8. Arbitrary
  `.ocio` configs are now read and evaluated headless by MOGA's own port of OpenColorIO's renderers
  ([section 6](#ocio)), the ACES 2.0 output transforms among them ([below](#ocio-aces2)), and an ACES workflow stays
  opt-in.
- **Kept with the file's id.** A file's interpretation is its entry's `colour` in `library/media.json`, set by
  `interpret_media` (a linked video too), so it follows the file when it moves or is renamed. A native engine reads
  the table itself (`media::ProjectColours`, read again when the file changes), so the Studio's stage, `moga-gpu serve`
  and every render and export draw what the project says with nothing passed along. A web engine reads its clips
  through its driver, so the page tells it (`/api/engine-source` answers `colours`; `web/src/engine-draw.ts` reads the
  table), and only what changed since it last heard (`runtime/engine-colours.ts`), since each change lets go of the
  clip. The ids the operations take are `core/colour-interpretations.json`, which a Rust test holds to
  `camera::INTERPRETATIONS`. A media package carries a file's interpretation (`MediaInfo.colour`), and one brought
  into a project keeps it unless the project already says otherwise; `list_media`, `list_references` and `search`
  show it, and search finds a file by its camera and curve.
- **Stills without the engine through a baked look.** Each still drawn for the project (a picture's or a video's
  placeholder, a media package's cover and frame strip, a picked project cover, `look` at a picture or a video, a
  reference's frame) uses the engine's baked look for the interpretation. We keep the 13 tables in
  `core/colour-luts/<id>.cube` (about 19 MB together) so the CLI, npm package and browser can use them without a
  native engine or a writable cache. From `engine/`, `MOGA_WRITE_CUBES=1 cargo test --lib the_baked_looks_are_these`
  regenerates them. The same test without the variable checks them against `camera::cube`.
- Each axis has 37 points. The input is R′G′B′ in the file's code values. The output is linear sRGB, including
  negative values and values above white. Clipping the corners or applying the display curve before tetrahedral
  interpolation loses colour near the gamut boundary. On a 23³ grid (each axis at (k + 0.37)/23, each triple
  moved 70% towards its mean), the largest per-interpretation p95 of the largest absolute channel error was
  2.29/255 (LogC4). Canon Log 2 reached 2.53/255 at 33 points and 2.51/255 at 35. The test
  `a_baked_look_draws_what_the_engine_draws` requires p95 ≤ 2.5/255 for each interpretation. This measures the
  table against the engine before resizing and compression. Individual pixels can differ by more.
- On desktop, `ops/media-read.ts` (`logLook`) marks Y′CbCr full range so swscale keeps Y′ at code / 1023.
  It narrows limited-range chroma by 219/224 to match `Planes::codes`, using the tagged matrix or BT.709 when
  untagged. ffmpeg interpolates in float, then clips to 16-bit RGB and applies the sRGB curve before encoding.
  The browser loads each table on demand. It reads the same planes as the web engine when WebCodecs exposes
  them, then applies the look before drawing the frame. Pictures and frames without readable planes use the
  decoded RGB pixels, where a decoder may already have clipped highlights.
- **Interpretations at import.** When `import_file` or `link_reference` assigns a video its first id,
  `ops/camera-metadata.ts` reads explicit camera metadata. The id, fingerprint and interpretation are saved
  together in the existing media table. Another import of an existing id preserves a manual choice, including
  clearing the interpretation. No XML or camera serial number is copied into the table.
  - MXF uses the picture descriptor's transfer characteristic (3210) and colour primaries (3219).
    [ARRI MXF ProRes, table 2](https://www.arri.com/resource/blob/223768/21fbcf5308b408dccc485db986b37ab5/2020-11-arri-mxfprores-metadata-specification-3-0-0-10-en-data.pdf)
    and [ARRI's sample clips](https://www.arri.com/en/learn/camera-systems/camera-sample-footage-reference-image)
    cover LogC3 and LogC4. The header check uses the first 2 MiB of ALEXA Mini LF `F003C013_190925_MN99.mxf`
    and ALEXA 35 `SM0001C026_231013_150841_p12SO.mxf`. A large fill item after the descriptor is harmless.
    [FUJIFILM GFX ETERNA, p. 22](https://dl.fujifilm-x.com/support/lut/GFX_ETERNA_WhitePaper_260206_v101.pdf#page=22)
    gives the labels for F-Log and F-Log2. F-Log2 C shares F-Log2's transfer characteristic, so the gamut is required.
    Sony's labels are its own, one transfer label for S-Log3 in S-Gamut3 and another in S-Gamut3.Cine
    ([MediaInfo](https://github.com/MediaArea/MediaInfoLib/blob/master/Source/MediaInfo/Multiple/File_Mxf.cpp)); two
    XAVC Intra originals from a Sony cinema camera carry them, and their XML says the same (#2666).
  - Sony MP4/MOV/M4V uses the capture gamma and colour primaries in the same NonRealTimeMeta camera group.
    A file imported by path can also bring this information from its sibling
    [M01.XML](https://huggingface.co/marcosprun/videos/blob/31aeb8311ff68bd7a8609a04fc77afe78f5be061/C0765M01.XML).
    A copied video is checked beside the original, before the link to that folder is lost.
  - A clip with no recognised metadata keeps its own tags. A hint never sets an interpretation by itself
    (Vain, 2026-12-17); see the next item.
- <a id="log-hint"></a>**A suspected Log clip.** After an import, the Studio asks `colour_hint` about each video
  that got no interpretation. It reads five frames' code values (`codesOf` in `ops/media-read.ts`, the key frame at
  or before the middle of each fifth, shrunk by averaging to 160 samples across; the browser reads the decoder's own
  planes and averages them the same way, `countPlanes`) and `core/log-hint.ts` calls it Log when all four hold:
  - the lowest 1 % of Y′ is at least code 92 of 1023: every Log curve's black is at code 92–128, SDR video's at 64;
  - 90 % of the samples' chroma is within 0.1 of neutral: a camera gamut and a Log curve keep colours flat;
  - the highest 1 % of Y′ is at most code 921: SDR reaches white (code 940) in a bright scene, while a Log curve
    keeps it for light many stops over grey;
  - no Y′ code holds more than 15 % of the samples: screen recordings and title cards pile up on one grey.

  Calibrated (2026-12-18) on 17 ALEXA 35 LogC4 H.264 proxies of ARRI's "Encounters" (black 0.145–0.278, chroma
  0.006–0.083, flat ≤ 0.117: all hinted), those clips decoded and re-encoded through the other curves (black ≥ 0.095),
  and SDR negatives: Netflix's "Chimera" 8- and 10-bit (black 0.062), Blender's "Tears of Steel", whose grade lifts
  its blacks to 0.117 but whose chroma is 0.11, and MOGA's own screen recordings (flat 0.32 and 0.43). The GH6
  samples DPReview published show why the highlight test is there: V-Log (black 0.22–0.24, white ≤ 0.573) is hinted,
  and the Standard profile of the same daylight scene, whose blacks sit at 0.115 for want of shadows, is not (white
  0.922). Its Cinelike D2 profile (black 0.169, white 0.873, chroma 0.086) is still hinted: a flat profile made to
  be graded looks like Log to these tests. Bit depth does
  not decide it: H.264 proxies of Log are 8-bit. A curve with more contrast than LogC4 spreads chroma more, so
  S-Log3 and F-Log footage of saturated scenes may go unhinted; the cost is a notice not shown.

  The notice names the clip (and its camera's maker when QuickTime's make or Sony's XML names one,
  `cameraMaker`) and its action opens the preview's curve menu with that maker's curves first. Neither the
  operation nor the notice writes the interpretation; the person's pick does, through `interpret_media`. A batch
  gets one notice, after the notice of what metadata set.

- **Choosing an interpretation in the Studio.** The preview header and the library menu for a video or
  picture offer the engine's presets and the file's own colours. The library shows the current preset on
  the card and in the list. Choosing the original colours clears the interpretation for the project. The
  notice offers to restore the previous preset. Neither action changes the source file.
  - Only an import that assigned a preset returns `autoColour`. The Studio names the file and preset in
    a notice with an action to use the original colours. A batch gets one summary. Importing the same
    file again never describes a manual choice as automatic.
  - The choice belongs to the media id. Clearing it with `interpret_media` and `colour: null` lets the
    file's tags determine the colours again, with sRGB as the fallback. Layers that inherit the preset follow this change. Restore writes the previous preset back to the same id.
  - **Hold for original** affects only the current preview. The Studio shows the source picture or reveals
    the video beneath the web stage's canvas. The native reference session bypasses the interpretation
    and any proxy while held. Releasing the button resumes the project's interpretation without a write.
    See the [Studio walkthrough](../../README.md#compare-camera-log-footage-with-its-original-colours)
    and [中文说明](../../README.zh-CN.md#对比-log-还原前后的色彩).
  - The Studio keys stills by interpretation. `reference_frame` reads a project picture with `picture`
    or a video with `reference`. In the web stage the video still runs the clock and sound while its
    decoded frames are drawn with the same camera table as the stills.

### Log on a video or picture layer

A shot can show the original beside the correction, or fade between them, while other shots keep the
file’s preset. The Studio’s fixed Log node and the properties panel edit the same TSX attributes through
`set_tsx_attr`. The library still shows the file’s own interpretation. Hold for original remains temporary.

```tsx
<Video
  id="reveal"
  src="media/camera.mp4"
  logStrength={[
    { at: 0, value: 0 },
    { at: 2, value: 100, ease: 'linear' },
  ]}
/>
```

- `logPreset` defaults to `"inherit"`. An explicit camera interpretation id replaces the file’s preset.
  Decode the camera codes once. A second conversion would treat linear light as camera codes.
- `logEnabled` defaults to true. False shows the original without erasing the preset or strength.
  Both the switch and the preset hold their values until the next key.
- `logStrength` defaults to 100. Zero uses the file’s tags. Intermediate values mix the two readings in
  linear working light before grades and LUTs. Each reading of a video may require a different Y′CbCr
  range, so the engine keeps separate decoders for the two readings. With no preset, both ends coincide.

### A colour space transform on a layer

<a id="layer-cst"></a>
_Accepted (2026-12-19, #2005); built (`engine/src/pictures.wgsl` `layer_cst`): the working space, the camera Log
spaces (the encodings written from `camera::encode` by `camera::wgsl`) and a configuration's spaces (`ocio:<name>`,
the config's own GPU programs of #2096, found through `engine/src/media/inputs.rs` as the files' input spaces are)._

Two placements of one clip can need different colour: one graded through a creative LUT made for ARRI LogC3, the other
as the file's preset shows it. A **colour space transform** (CST) is a fixed node of a video or picture layer, after
its Log node, with four attributes the graph's node and the properties panel both edit through `set_tsx_attr`:

```tsx
<Group id="look">
  <Video id="graded" src="media/camera.mp4" cstTarget="logc3-awg3" />
  <Grade id="lut" lut="media/looks/arri-film.cube" />
</Group>
<Video id="plain" src="media/camera.mp4" />
```

- `cstSource` and `cstTarget` name a space: `"working"` (the default for both), a camera Log curve with its gamut as
  code values (the interpretation ids, `engine/format` `CST_SPACES`), or `"ocio:<name>"`, a space of the project's
  configuration by name, alias or role. Both hold their value until the next key.
- `cstEnabled` defaults to true and holds its keys; `cstStrength` is 0 to 100 (default 100) and eases. Off is
  strength 0: the layer as its Log node draws it.
- The media table, the file's interpretation and every other placement are left as they are.

**The input and the transform do different jobs.** The Log node (an input override, `logPreset`, or the file's
interpretation) says what the file's codes are, and decodes them once into the working space. The CST converts the
picture that comes out of it, for this placement only. At each step:

| step                   | takes                                                                                                    | gives                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| decode (the Log node)  | the file's codes                                                                                         | linear working light, with an SDR film's highlight roll-off (section 5)                                                                            |
| read as `cstSource`    | `working`: that light; a camera or a config's space: the Log node decodes the file's codes in it instead | linear working light                                                                                                                               |
| convert to `cstTarget` | that light                                                                                               | `working`: the same light; a camera: its gamut and curve, as code values; a config's space: the config's conversion from the working space into it |
| back to working        | the target's values                                                                                      | `working` as it is; a camera's codes or a config space's values taken as display values, as a LUT takes them                                       |
| strength               | the picture as it came in, and as converted, both in working light                                       | their mix, in linear working light                                                                                                                 |

So a camera target makes the placement look flat, as the camera's own codes do on a monitor, and a `<Grade>` whose
LUT expects that camera's Log, laid over it in its group, gets exactly those codes (a LUT takes display values: section
4), and gives display values back into the working space. Nothing after the transform sees code values as light: the
layer is composited, blurred and blended in working light like any other. The strength never mixes code values: the
untouched picture and the converted one are mixed as light (with both ends the working space the two coincide, and the
transform does nothing).

**Never decoded twice.** A camera `cstSource` says the file's codes are that camera's, so the Log node decodes them as
that camera (from the decoder's own planes, as a preset does), whatever the file's interpretation says, and the
transform goes on from that light: the codes are decoded once. A config's space as the source is the same: the Log
node reads the file in it exactly as `logPreset="ocio:<name>"` would (a camera's codes over 1023, rolled off in an SDR
film; section 8's input spaces). A layer whose `logPreset` names a camera or a config's space while its `cstSource`
names one too says two different things about the same codes, and is refused when it compiles (`cst-double-decode`;
with `logEnabled={false}` the preset is kept and the source decides). A transform at strength 0,
or switched off, leaves the layer exactly as its Log node draws it.

**A configuration's spaces.** `ocio:<name>` names a space of the project's configuration (section 7) by name, alias
or role. As a source it is the file's input space for this placement (above); as a target the config's processor from
the working space into it runs on the GPU (its program kept once in `colour_programs`, `ocio_run`), and its values come
back as display values. One space as both ends gives the file's own values back for a picture encoding (a camera's
light is rolled off first in an SDR film, as camera Log is). A space the project's config does not have, or a project
without one, draws the layer without its transform, and the engine says why once. `set_project_colour`
first reads every layer's `ocio:` spaces (`ops/registry/cst-uses.ts`) and refuses a config that lacks one, or cannot convert
it, before anything is written (`ocio/cst-space`, listing each file, layer, attribute and why).

Checked by `engine/format` (`layer_cst_holds_its_spaces_and_switch_but_eases_strength`,
`a_cst_source_that_decodes_refuses_a_layer_that_already_decodes_the_file`), the GPU in `engine/src/gpu.rs` (every camera
encoding within 1.5 of 255 of the CPU's; each placement of one picture on its own: identity, bypass, half strength
mixed as light, a camera source decoded once by the Log node, LogC3 and back through a grade's LUT, frames drawn the same
playing forward and back; a clip decoded once for a camera source) and `engine/src/gpu/input_tests.rs` (a config's
target within 0.9 of 255 of the CPU's conversion, at full and half strength, through a log curve, a 1D table and a 3D
look; a config's source decoded exactly as its preset; a picture encoding there and back to the file's own values; a
space the config lacks drawn without the transform), `test/layer-cst.test.ts` (the operations,
keys and the configuration check) and the Studio's `studio/test/layer-log.test.tsx`.

## 6. Colour configurations (OpenColorIO)

<a id="ocio"></a>
_Accepted (2026-12-18, #2002); built headless in `engine/format/src/ocio/` (feature `ocio` of moga-format) and
offered as `inspect_colour_config` and `convert_colour`. Choosing one for a project, with the working space the engine
composites in, is section 7 (#2003); media input spaces are #2004, a layer's colour space transform #2005, display
and view #2006, ACES 2.0 #2007 (tracking #2008)._

A **colour configuration** is an OpenColorIO config (`.ocio`) with the files it names: colour spaces with their
transforms to a scene or display reference, roles, displays with views, view transforms and looks. MOGA's built-in
path (sections 1 to 5) stays the default and is not changed by any of this; a configuration is used only where a
person chooses one.

**One bundle, nothing else.** A config is read from a `Bundle`: its text and the files it may name, by their paths
from its own folder. Nothing a config does reaches the machine, so the same bundle converts the same way on any
computer, in the browser and offline:

- A `FileTransform`'s `src` is looked up along the config's `search_path` (the config's folder when it has none),
  first match wins, as OpenColorIO looks. Every candidate is a path inside the folder: an absolute path, a drive
  letter, a URL, or a `..` that climbs out (in `src` or in a search path entry) is refused (`ocio/path-escape`), and
  so is a link in the folder that leads outside it (Node and the native reader check the real path). `wants(config)`
  lists the candidates, so a config beside a large folder reads only them.
- `$NAME`, `${NAME}` and `%NAME%` take their values only from the config's own `environment:` section. MOGA never
  reads the process's environment (`ocio/environment`): a config that relied on `$SHOT` gets a default in its
  `environment:` or is refused.
- A missing file (`ocio/missing-file`, naming every place it was looked for) or a LUT that does not read
  (`ocio/lut`, with its line) fails the load. A transform or LUT kind MOGA does not evaluate does not: the spaces that
  need it are listed `usable: false` with why, and converting through one fails with that reason
  (`ocio/unsupported`), so a large studio config can still be inspected and its other spaces used.
- No network, no built-in config URIs (`ocio://`), no OCIOZ archives yet.

**The subset MOGA evaluates.**

| part       | supported                                                                                                                                                                                                                                                                                                                                                                                                                                                   | refused, with why                                                                                                                                                                                                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| profile    | `ocio_profile_version` 1 and 2.0 to 2.6                                                                                                                                                                                                                                                                                                                                                                                                                     | 2.7 and later                                                                                                                                                                                                                                                                                      |
| config     | colour spaces (scene and display reference, aliases, families, encodings, categories, `isdata`), roles, `inactive_colorspaces`, displays with views and `shared_views`, active displays and views, view transforms, `default_view_transform`, looks (listed)                                                                                                                                                                                                | named transforms, viewing rules and virtual displays are read past (`ignored` in the inspection)                                                                                                                                                                                                   |
| transforms | `MatrixTransform`, `ExponentTransform` (clamp, mirror, pass_thru), `ExponentWithLinearTransform` (linear, mirror), `LogTransform`, `LogAffineTransform`, `LogCameraTransform`, `CDLTransform` (noclamp, OpenColorIO 2's default, and asc), `RangeTransform`, `GroupTransform`, `ColorSpaceTransform`, `BuiltinTransform` (the styles the Academy's ACES configs use, ACES 2.0 output transforms included, [below](#ocio-builtin)), each forward and inverse | `BuiltinTransform`'s other styles (ACES 1 output transforms among them), `FixedFunctionTransform`, `ExposureContrastTransform`, the grading transforms, `LookTransform`, `DisplayViewTransform`, `AllocationTransform`, inline LUT transforms; a CDL read from a file; anything that changes alpha |
| files      | `.cube` (Iridas `DOMAIN_MIN/MAX`, Resolve `LUT_1D/3D_INPUT_RANGE` with a 1D shaper), `.spi1d`; 3D read trilinearly or tetrahedrally (`tetrahedral`, `best`); a 1D table inverted when every channel rises strictly                                                                                                                                                                                                                                          | `.clf`, `.ctf`, `.spi3d`, `.3dl`, `.csp` and the rest; a 3D table used inverted; a 1D table with flat or falling stretches used inverted                                                                                                                                                           |

Between a scene-referred and a display-referred space a conversion goes through the config's
`default_view_transform` (else its first scene-referred one), as OpenColorIO does; a data space at either end converts
nothing. Spaces are found by name, alias or role without regard to case.

**Alpha.** No colour transform changes alpha in MOGA: a matrix, exponent or offset that would is refused. Straight
colour is converted as it is. Premultiplied colour is divided by alpha, converted and multiplied back, because every
transform but a matrix is non-linear; a pixel with alpha 0 keeps its colour, as nothing can be divided out of it.

**Fingerprint.** `Config::fingerprint` is XXH3-128 of the evaluation's own version (`moga-ocio-cpu 1`, raised when an
op's arithmetic changes), the config's bytes, and each file the config uses with its path in the bundle; a file in
the folder that it does not use changes nothing. A `Processor`'s fingerprint adds the two spaces' own names, so a
frame cached under it is let go of when the config, any LUT it uses, or either end changes, whatever the file names
and dates say.

**How MOGA evaluates it, and why not the `ocio` crate at run time.** The subset is MOGA's own Rust in moga-format,
whose arithmetic (constants, clamps, order of operations) follows OpenColorIO's CPU renderers as the BSD-3-Clause
`ocio` crate ports them, with their copyright notices kept in `ops.rs` and credited in the Studio's licences. The
crate itself stays a dev-dependency of the engine only (section 5):

- Wasm and the bundle: the crate reads LUTs with `std::fs` and context variables from the process environment, and has
  no way to be handed files from memory, so in the browser a config with a LUT does not load, and on a computer a
  config could reach past its bundle.
- Size: the crate built for `wasm32` with `opt-level = "s"` and LTO, reading one config and running one processor, is
  3.03 MB; the subset adds 0.39 MB to the Node compiler Wasm (4.31 to 4.70 MB, before `wasm-bindgen`).
- GPU: each op of the subset is a few lines of WGSL, to be written from the same Rust constants as camera Log's
  curves are (`camera::wgsl`), so the CPU and the GPU keep one source when #2004 to #2006 draw with it.
- The ACES 2.0 output transforms (#2007) need OpenColorIO's fixed functions: they are ported into this module the same
  way, as the other built-in transforms are ([below](#ocio-builtin), [ACES 2.0 output](#ocio-aces2)).

**Checked against OpenColorIO itself** (`cargo test` in engine/format, `test/colour-config.test.ts` through the
registry). The fixture `engine/fixture/ocio/mini-v1` is a small versioned config with a 9-point 3D `.cube` and a
64-entry `.spi1d` under a search path given by an environment variable of its own; `engine/fixture/ocio/reference.py`
ran PyOpenColorIO 2.6.0 (Linux wheel, `OPTIMIZATION_NONE`, 32-bit float) on 15 colours (grey, black, white, 4 and 16
above white, primaries, saturated colours, colours with negative parts, a skin tone, near black) through 21
conversions covering every kind of transform both ways, the view transform's tetrahedral and trilinear 3D table, and
names, aliases and roles, and pinned the files' SHA-256. All 300 colours land within 6e-8 (relative, below 1
absolute) of OpenColorIO's; the tests allow 1e-6 for another platform's maths library. The one conversion MOGA
refuses, `sRGB Display` to `Film Log`, needs the 3D table inverted. OpenColorIO's own default processor (fast powers
and logarithms, its inverse 3D table) lands up to 1.3e-2 from its exact figures on these colours, mostly in that
inverse. Premultiplied colour at alpha 0.5 and 0.125 matches the straight figures within 4e-6. A hue sweep over ten
stops around grey (36 864 colours, ACEScg to sRGB Display through the tetrahedral view) lands within 1.8e-7 of
OpenColorIO's.

### Built-in transforms

<a id="ocio-builtin"></a>
_Accepted (2026-12-19, part of #2007); built in `engine/format/src/ocio/builtin.rs` and `fixed.rs`, drawn by `ocio.wgsl`
kinds 10 to 12._

The Academy's ACES configs (the CG and studio configs, ACES 2.0 and 2.1, OpenColorIO 2.5 and 2.6) write most of their
camera, ACES and display spaces as `!<BuiltinTransform> {style: …}`: transforms OpenColorIO builds in code, not in the
file. MOGA builds each style it has from what OpenColorIO builds it from (`BuiltinTransformRegistry`, `ACES.cpp`,
`Displays.cpp`, the camera files), as ordinary transforms run by the ops above:

- **Matrices** from the same primaries, whites and adaptation (none, Bradford, CAT02) in double precision, as
  `ColorMatrixHelpers.cpp` builds them, then applied in single precision as any matrix is.
- **Ranges, logarithms and powers** as `RangeTransform`, `LogTransform`, `LogCameraTransform`, `ExponentTransform` and
  `ExponentWithLinearTransform`: ACEScct, ADX's log step, and the displays' gammas and sRGB-shaped curves.
- **Curves** (`fixed.rs` `Curve`): PQ both ways, HLG both ways, Canon Log 2 and 3, Apple Log, ACEScc and ADX's
  density table. OpenColorIO samples these into 1D tables, 4096 entries on 0 to 1 or one entry a half float (65 536),
  and reads them with linear interpolation. MOGA evaluates the formulas the tables are sampled from, in single
  precision, with the tables' own edges: a 0-to-1 table clamps what it reads and its inverse what it gives back; a
  half-float table reads within ±65 504 (a NaN as 0) and holds a NaN as 0 and an infinity as the largest float, and
  its inverse reads only between the table's two ends. The shader evaluates the same formulas with the same constants,
  which the program carries (a curve's body is its ends and its constants), instead of a 65 536-texel table in every
  program that reads PQ, and the formula is closer to the curve than the table is.
- **Fixed functions**: the ACES 1.3 reference gamut compression (`ACES_GAMUT_COMP_13`, in AP1) and BT.2100's surround
  (`REC2100_SURROUND`, HLG's system gamma for a 1000-nit display), as `FixedFunctionOpCPU.cpp` renders them.

The styles: the AP0 and AP1 to XYZ and Rec.709 utilities; ACEScc, ACEScct and ACEScg to ACES2065-1; ADX10 and ADX16;
the ACES 1.3 gamut compression LMT; Canon Log 2 and 3 with Cinema Gamut; Apple Log with BT.2020 and Apple Wide Gamut;
the Rec.1886, gamma 2.2, sRGB, gamma 2.6 P3, Display P3, PQ (Rec.2100, P3-D65) and HLG displays and curves; and the
ACES 2.0 output transforms ([below](#ocio-aces2)). A style outside them (an ACES 1 output transform, ARRI's or Sony's
built-in curves, which the ACES configs write as `LogCameraTransform` instead) is read and reported unusable with its
name, as any transform MOGA does not evaluate.

**Checked against OpenColorIO** (`cargo test` in engine/format). `engine/fixture/ocio/builtins.py` ran PyOpenColorIO
2.6.0 (`OPTIMIZATION_NONE`, 32-bit float) on all 36 styles forward and inverse, on reference.py's 15 colours and three
more across 0 to 1, into `builtins.json`. MOGA lands within 3.5e-5 (relative, below 1 absolute) of OpenColorIO's on
every one it holds in single precision (three of 1296 overflow there, a Log curve decoding a code of 16): matrices,
logarithms, powers and the fixed functions within 6e-8, the curves within their tables' interpolation, worst on ADX's
inverse and PQ, where a half float's step is widest against the curve's bend. The test allows 1e-4. The studio config
`studio-config-v5.0.0_aces-v2.1_ocio-v2.6`, exported by PyOpenColorIO, loads with all 59 spaces usable, and its 68
conversions from each scene space to ACEScg and between each display space and CIE XYZ D65 land within 2.6e-5 of
OpenColorIO's on six colours. On the GPU (`programs_tests.rs`), every style both ways on the 13×13×13 sweep and on
light and codes from −70 000 to 70 000 lands within 1.5e-4 of the CPU on llvmpipe, worst on PQ's decode, whose power
of 6.3 multiplies the error of the GPU's `log2` and `exp2`; within the 2e-4 the test allows.

### ACES 2.0 output transforms

<a id="ocio-aces2"></a>
_Accepted (2026-12-19, part of #2007); built in `engine/format/src/ocio/aces2/` and `builtin.rs`, drawn by `ocio.wgsl`
kind 13._

The ACES 2.0 configs' view transforms are the 31 `ACES-OUTPUT - ACES2065-1_to_CIE-XYZ-D65 - … _2.0` styles: SDR and HDR
video and cinema, from 100 to 4000 nits, limited to Rec.709, P3 or Rec.2020, some D60 simulated, some with a linear
scale for a cinema's 48 or 108 nits. OpenColorIO builds each as a chain, and MOGA builds the same chain from the same
numbers: AP0 to AP1 clamped to the range the peak allows, the `ACES_OUTPUT_TRANSFORM_20` fixed function (the
tonescale, the CAM16-based chroma compression and the gamut compression to the limiting primaries, with the peak and
those primaries as its parameters), the clamp to the peak, the white scale and linear scale where the style has them,
and the limiting primaries to CIE XYZ D65.

- **The fixed function** is the pure-Rust `ocio` crate's port of OpenColorIO's `ACES2` code (0.3.1, BSD-3-Clause),
  vendored into `aces2/` with only what the output transform uses: it builds the per-peak tables (360 hue cusps,
  the gamut's reach, the upper hull's gamma) once when the processor is built, as OpenColorIO does, and evaluates
  each colour in single precision.
- **On the GPU** the program carries the fixed function's parameters and its tables (about 490 texels a style), and
  `ocio.wgsl` evaluates the same steps, so a view is one program like any other conversion, not a baked 3D LUT.

**Checked against OpenColorIO** (`cargo test` in engine/format): all 31 styles both ways, on the 18 colours of
`builtins.json`, land on PyOpenColorIO 2.6.0's figures exactly (1116 of 1116, a difference of 0). Every display and
view of `studio-config-v5.0.0_aces-v2.1_ocio-v2.6` from ACEScg (51) lands within 6.7e-5 of OpenColorIO's
`DisplayViewTransform`, worst on the PQ displays, where the analytic PQ curve and OpenColorIO's half-float table differ.
On the GPU (`programs_tests.rs`, llvmpipe) the forward transforms land within 1e-5 of the CPU; the inverses within
5e-4, worst on colours outside the limiting gamut, where the inverse's hue and chroma search is ill-conditioned and a
GPU's `atan2`, `pow` and `exp2` move it further. The test allows 2e-3 for an inverse output transform.

### On the GPU: one interpreter, programs in one texture

<a id="ocio-gpu"></a>
_Accepted (2026-12-18, part of #2004; used by #2004 to #2006)._

A conversion is drawn by the same ops, in the same order, with the same constants as on the CPU. `Processor::program`
writes its ops as RGBA 32-bit float texels: a header (op count, texels that follow), then for each op a header (kind,
flags, a scalar, a length) and its body (a matrix's three rows with their offsets, an exponent, a moncurve's five
figures, a log's constants, a CDL's slope, offset and power, a range's scale and bounds, a 1D table's rows, a 3D table's
values in OpenColorIO's blue-fastest order). `ocio.wgsl`'s `ocio_run(rgb, start)` reads a program from where it starts
and runs its ops in a loop over a `switch`; there is no WGSL written per conversion.

- **One texture for every program.** The renderer keeps all programs in one `Rgba32Float` texture 2048 texels wide
  (`gpu/programs.rs`, frame bind group 0, binding 5), a program's texels running on from row to row. A program is kept
  once, by an XXH3 hash of its texels, and a draw names it by the texel it starts at. The texture grows by doubling its
  rows, which rebuilds the frame bind group once; a frame that uses no configuration costs nothing but the binding.
- **Why not a pipeline per conversion.** OpenColorIO's GPU path writes a shader per processor. In MOGA that would mean
  a pipeline compiled per pair of spaces on each device, the first frame with a new pair waiting on it (seconds on
  some Android and browser drivers), pipelines multiplied across every blend and mask variant, and a second copy of
  every op's arithmetic in generated WGSL. An interpreter has one pipeline set, compiled once; a layer's conversion
  is data, so a new configuration or a changed LUT is a texture upload, never a compile. The cost is a loop and a
  `switch` per pixel and texel fetches in place of constants; table lookups are texel fetches either way.
- **Only two shaders hold the interpreter**: `config_picture_fs`, for pictures read or converted through the project's
  configuration, and `present_fs`, for a frame with a display view. A compiler inlines all of it into any shader that
  may call it, whatever the uniform says: on D3D12, whose compiled shaders are not kept from one start to the next, it
  was 1.8 s of the 2.6 s the renderer's shaders took DXC, on every start of every project (#2401). A project with a
  configuration has `config_picture_fs` made on a thread of its own there and on Metal as it opens
  (`Renderer::expect_colour_config`), the view's present is made with the first frame that has one, and on D3D12 the
  pipelines every film may need are made on a thread each (`gpu/pipelines.rs`). The one for the blend modes that read
  their backdrop is made only for a film that has one (`Comp::may_read_backdrop`), found as the film opens
  (`Renderer::expect_blend_modes`), or once the Studio opens a menu of blend modes, on D3D12 and Metal, where a thread
  of its own makes it (`Renderer::offer_blend_modes`; on Vulkan no thread may call the driver, `gpu/pipelines.rs`
  `on_threads`, and the first frame with one makes it): DXC takes 0.4 to 1.2 s over it on an i5-12600KF, more than
  over any other, and most films never draw with it (#2712). A frame that needs it sooner waits for it, so the first
  such mode picked in a film that had none may hold the preview that long, once for each start of the app; no frame is
  drawn without it.
- **Unfiltered reads.** Tables are read with `textureLoad` and interpolated in the shader (linear 1D, trilinear or
  tetrahedral 3D, a binary search for an inverted 1D table), as the CPU does, so the result does not depend on a
  device's filtering precision and float textures need no filterable feature.
- **Checked against the CPU.** `programs_tests.rs` draws every conversion between usable spaces of `mini-v1` on a
  13x13x13 sweep from -0.25 to 16 on the GPU and compares it with `Processor::apply_rgb`. The 256 996 colours the
  CPU holds (8 841 overflow there) land within 2.2e-5 (relative, below 1 absolute) on llvmpipe and 2.7e-5 on an Apple
  M2 Pro (Metal), worst on `Graded Film` to `ACEScg` through the tetrahedral 3D table and the CDL's power, and the
  GPU gives no NaN or infinity where the CPU does not; the test allows 2e-4 for other drivers' `pow`, `log2` and `exp2`.
  Since the fixture's built-in ACEScct space became usable (#2007), 304 569 colours are compared, within 2.1e-5 on
  llvmpipe, measured against the colour's largest channel: ACEScct's code 2.5 decodes to 2^34, and the matrix into
  ACEScg leaves a channel that is the difference of two such values, which carries their rounding, not its own.

## 7. A project's colour configuration and working space

<a id="project-colour"></a>
_Accepted (2026-12-18, #2003); built. Operations `project_colour`, `set_project_colour`, `reset_project_colour`
(`ops/project-colour.ts`); the Studio's 工程设置 → 色彩管理 (`studio/features/project-colour.tsx`)._

A project uses MOGA's built-in colour management (sections 1 to 5) until someone chooses an OpenColorIO config for
it. Nothing is written for the built-in path: a project without `colour` in its moga.json draws exactly as before,
and opening, rendering or syncing it never adds one.

**What the project keeps.**

```text
media/colour/<folder>/      the config and every file it uses, copied whole from the folder chosen
moga.json colour            { config: "media/colour/<folder>/config.ocio", working: "ACEScg",
                              fromBt709: [[…], […], […]] }   BT.709 linear RGB → the working space's, by rows
```

- The copy makes the project portable: it opens, renders and exports the same on a clean computer, offline, from a
  project package, a cloud save or a live copy, whatever was installed where the config came from. Paths in
  moga.json are from the project's folder. Choosing another config replaces the copy; `reset_project_colour`
  removes the setting and the copy and leaves media, their colour interpretations and every element's own edits as
  they are.
- The matrix is kept beside the name so every engine draws the same without reading the config: the native engine,
  the web version's and the Hub's (whose Worker has no OCIO code) all take `fromBt709` alone. `project_colour`
  evaluates the copy again and says `ocio/stale` when the config no longer gives that matrix (edited by hand, or
  synced without its moga.json), with choosing the space again as the recovery.
- A copy that no longer reads (a file deleted, or still on its way from another device) is reported by
  `project_colour` as `problem` with a `recovery` (copy the config in again, or go back to built-in), never thrown;
  the engines keep drawing with the stored matrix meanwhile.
- The Studio picks the config's folder with the system's picker on the desktop (MOGA copies from the path) and the
  browser's in the web version, which sends the folder's config, LUT and CDL files (`set_project_colour { files,
  name }`). Where nothing can ask (Linux, a MOGA on another computer) the path is typed.

**The working space.** It must be scene-referred, not data, and linear light: the config's conversion from it to the
reference is checked on probe colours to be a 3×3 matrix within 2e-5 (`ocio/not-working` otherwise, naming why).
The config ties it to MOGA's linear BT.709 through its `aces_interchange` role (ACES2065-1, OpenColorIO 2's
convention): ACES AP0 to XYZ is OpenColorIO's own `UTILITY - ACES-AP0_to_CIE-XYZ-D65_BFD` (Bradford to D65), XYZ to
BT.709 the BT.709 primaries. A config without that role cannot tie its spaces to MOGA's colours
(`ocio/no-anchor`); its spaces are still listed with why. The default is the working space chosen before, else
the config's `scene_linear` role. Code: `engine/format/src/ocio/working.rs`.

<a id="working-space-ocio"></a>
**The engine composites, grades and blends on the working space's primaries.** This is the industry's practice (Nuke,
Resolve's colour-managed timelines, ACES pipelines): a multiply, a screen, a saturation change or a blur in ACEScg is
the one a colourist expects there, and the same in every application that shares the config. The textures still hold
linear light, unbounded, premultiplied, with 1.0 at reference white; only the primaries change.
`engine/src/colour.rs` `Working` carries the matrix both ways; a matrix within 1e-5 of identity is BT.709 itself, and
every shader skips the conversion then, so a project on the built-in path or on a config whose working space is
linear Rec.709 draws bit for bit as before (`engine/src/gpu/working_tests.rs`).

How each kind of content enters the working space:

| content                                                               | how it enters                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| authored colours (CSS, tokens, fills, strokes, gradients, the ground) | sRGB-encoded, linearised as section 1 says, then BT.709 linear → working by the matrix                                                                                                                                                                           |
| text                                                                  | its fill colour as above; glyph coverage is shaped in display-encoded BT.709, as before, then converted in                                                                                                                                                       |
| pictures and video                                                    | decoded to BT.709 linear from their own tags or colour interpretation (sections 2 and 5), then → working; or read in an input colour space of the config ([section 9](#input-space))                                                                             |
| alpha                                                                 | never changed: the matrix is linear, so premultiplied colour converts as it is                                                                                                                                                                                   |
| grades (section 4)                                                    | work on working values; luminance (saturation, luma masks) is BT.709's weights on the colour converted back to BT.709; a LUT, which is authored for display-encoded BT.709, and a grade's opacity mix in display encoding convert out and back around themselves |
| blending (section 3)                                                  | linear blends happen on working values; a composition set to blend in sRGB converts to display-encoded BT.709, blends and converts back                                                                                                                          |
| blurs, shadows, glows                                                 | on working values, linear in light as before                                                                                                                                                                                                                     |
| displacement maps                                                     | read as display-encoded BT.709 values, as before                                                                                                                                                                                                                 |

**Out of the working space.** The output's matrix (section 2) is composed with working → BT.709, so a render's
`colour` (sRGB, Display P3, BT.2020 PQ/HLG…) is what it was: the working space changes where compositing happens, not
what a frame is delivered as. The preview window shows the same pixels the export writes for the same output space.
Preview display settings (which display and view the window shows, the monitor view of section 8) stay the
computer's own and are never written into the project; export intent (the render's output space, and the project's
delivery view, section 8) stays the render's and the project's. The 8-bit sRGB fast path is
used only when the working space is BT.709.

**Every engine is told.** A protocol request `{ op: "working", fromBt709 }` sets the painter's working space
(`engine/src/protocol.rs`), sent by the server's engine session, the stage, the web version and still/video renders
(`--working` on `moga-gpu`) from moga.json (`ops/project-working.ts`). A baked frame's cache key includes the matrix
when it is not BT.709, so frames drawn in one working space are never reused in another; the video encoder's
conversion is made again when its working space changes.

**Sync, packages and older MOGA.** The copy is media bytes: live copies get it lazily like any media and fetch the
config's files when `project_colour` reads it; cloud saves keep it; a project package carries only the folder in use.
`set_project_colour` and `reset_project_colour` are project writes for review and sync. A MOGA from before this
ignores moga.json `colour` and composites in BT.709 (normal blends of colours inside sRGB look the same; multiply,
screen, saturation and other primaries-dependent steps differ), syncs `media/colour/` as ordinary files, and refuses
to open a project package that carries a config (its file types were not allowed in packages before).

**Selections that depend on the config.** Each of #2004 to #2006 adds its own check that `set_project_colour` runs
before it replaces a config, so a change that would leave one invalid is refused with the selections it breaks, before
anything is written. The delivery and monitor views' check is section 8's; a layer's colour space transform
(`cstSource`, `cstTarget` as `ocio:<name>`) is checked so too ([section 5](#layer-cst)); files and layers read in its
spaces are section 9's ([input space](#input-space)).

## 8. Displays and views: what a screen shows, apart from what a film delivers

<a id="views"></a>
_Accepted (2026-12-18, #2006). Built: the conversion (`engine/format/src/ocio/view.rs`), the operations `colour_views`,
`set_monitor_view`, `set_delivery_view` and `convert_colour { display, view }` (`ops/colour-views.ts`), set_project_colour's
check, and the Studio's monitor view chip (`studio/features/monitor-view.tsx`) and 交付视图 (`project-colour.tsx`).
The engine draws a view once on the finished frame on the GPU processor of #2096: the painter's view travels with
each frame it paints (`Painter::view`, `Prims::view`), and the present pass runs it in place of the output transform
(`present_colour`). The engine protocol's `view { display, view }` finds it in the config the engine reads (#2004's
`colourConfig`; natively the project's moga.json) and finds it again when that config changes. `render` and
`export_frame` draw through the delivery view with `moga-gpu --view`, `still`, `look` and covers on the kept engine
(`ops/engine-session.ts`), and the Studio's preview, web and native, through this computer's monitor view, which the
engine source answers (`monitorView`, `ops/colour-views.ts` previewView) and a choice in the chip loads again._

A configuration's displays each list views: a view transform (scene light to a display's light, the tone scale and
gamut mapping) and the display's colour space (that light encoded for the screen), with looks before them. A person
reviewing a film on one screen picks the view that suits it; the file delivered to someone else must not change
because of that pick. So MOGA keeps two choices, made from the same list and never read for each other:

| choice            | what it is for                                            | kept                                             | who reads it                                      |
| ----------------- | --------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------- |
| **monitor view**  | what this computer's preview shows                        | the MOGA home (`monitor-views.json`, per folder) | the Studio's preview, and nothing else            |
| **delivery view** | what renders, stills, `look` and covers are drawn through | moga.json `colour.delivery: { display, view }`   | `render`, `export_frame`, `still`, `look`, covers |

- The monitor view starts on the config's first active display's first active view MOGA can draw. **Bypass** shows
  MOGA's own output (section 2) for a while and keeps the view to come back to; the Studio's chip is filled while it
  is on, so a bypassed preview is never taken for the view. A monitor may show any view, a data or linear one too (to
  look at working values as they are). Two people on two screens each keep their own; nothing about it syncs.
- The delivery view is the project's, so a render on any computer, a cloud copy or the Hub's engine delivers the same
  pixels. Without one, delivery is MOGA's own output, exactly as before (section 2): choosing a config never changes
  a film until someone chooses a delivery view. A render can still ask for another (`view: { display, view }`), for
  none (`view: "none"`), or to **match the monitor view** (`view: "monitor"`): the view it took is answered by name, so
  the same render can be asked for again on another computer without that computer's preview.
- Thumbnails, library covers, project package covers, `still` and `look` are reference pictures: they are drawn through
  the delivery view (or MOGA's own output), never the monitor view, so a cover made on one computer is the cover on
  every other, and a frame cached for one is never drawn for another.

**The conversion.** `Config::view_processor(working, display, view)` is OpenColorIO's DisplayViewTransform on the
subset section 6 evaluates: the working space to each look's process space and through it (`+look` forward, `-look`
inverted; alternatives with `|` are refused), then to the view transform's reference (bridged by the default view
transform when that reference is the other kind), through the view transform, and from the display reference into the
display's colour space (`<USE_DISPLAY_NAME>` names the space after the display). A version 1 view (a colour space and
no view transform) is a conversion to that space; a data space at either end shows the values as they are. Checked
against PyOpenColorIO 2.6.0's `DisplayViewTransform` (`reference.py`, the `views` of reference.json: the fixture's
three views, from ACEScg, linear Rec.709 and a Log space, and two views with a look forward and inverted): within 6e-8,
as the colour-space conversions are. A processor's fingerprint is the config's with the working space, the display and
the view, so a frame cached under one view is never shown under another, and none is shared with a conversion between
two spaces.

**Exactly once, after compositing, on the right kind of file.** The engine composites in the working space (section
7); a view runs once on the finished, premultiplied frame (straight colour converted, alpha untouched, as section 6),
and its result is the display's code values. Those are written as they are: the output transform of section 2 is not
applied again, and the file is tagged as the render's `encode.colour` says. What a view ends in decides what it can be
written as, by its colour space's `encoding`:

| the view ends in                                                      | written as                                  | otherwise                             |
| --------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------- |
| `sdr-video` (or a display space that names none; any version 1 space) | `sdr` or `p3`                               | refused, naming the colours it can be |
| `hdr-video`                                                           | `pq` or `hlg`, named by the render          | refused without one                   |
| linear light, a log curve or data                                     | never delivered (`colour/view_not_display`) | a monitor may still show it           |

So a display view is never baked into scene-linear or log values, and SDR code values are never tagged as HDR. Which
primaries and curve the display space encodes (sRGB or Display P3; PQ or HLG) only the config knows; MOGA tags the file
with the colour the render names and does not check that it is the display's own. A transparent render keeps its
alpha and is SDR (section 2); an `extended-linear` window is not a delivery.

**Changing the config.** `set_project_colour` checks the choices that depend on the config before it writes anything
(section 7): a config or working space that cannot draw the project's delivery view (gone, or now refused) is refused
with `colour/breaks_delivery` and every selection it breaks, unless `release: true` lets the delivery view go (MOGA's own
output again). This device's monitor view, when the new config lacks it, goes back to the config's default and is
answered as released; a config that still has the delivery view keeps it. `reset_project_colour` forgets both.

**Verification (#2006's acceptance).** Changing only the monitor view (another view, bypass, a data view) leaves the
delivery view and its fingerprint unchanged (`test/colour-views.test.ts`) and the exported PNG byte for byte the same
(`test/delivery-view.test.ts`). Against MOGA's CPU evaluation of the view (itself within 6e-8 of OpenColorIO): an
exported frame and a cover within 1 code of 255, a half-transparent patch keeping its alpha with its straight colour
within 2, an H.264 film decoded back within 4 (8-bit 4:2:0 at CRF 18), neutral UI white staying neutral; on the GPU
(`engine/src/gpu/view_tests.rs`, lavapipe) every patch within 1.6 codes, twice white added over white reaching the view
as a highlight rather than clipped, and the encoder writing the view's codes without a second output transform. A
cover's name holds the view's fingerprint, so a cover kept for one delivery view is never shown for another or for
none. The preview, drawn by the engine in the protocol the stage speaks, is within 2 codes of the CPU through the
monitor view, and bypassed is MOGA's own output byte for byte as an export without a view; a view the config lacks is
refused and nothing is kept. A baked frame's key names the view, and a baked frame shown again (its pixels already
the view's codes, `Frame::codes`) leaves through none, so a view never runs twice. The native stage's kept frames, in
memory and on disk, are under a stamp that names the view's program too (`Stage::restamp`): choosing another view lets
those in memory go, and choosing it again finds its own on disk (`formal/monitor-view`).

## 9. A file's input colour space from the config

<a id="input-space"></a>
_Accepted (2026-12-18, #2004); built, with the Studio's choices (`studio/features/media-colour.tsx`). `moga_format::ocio::Config::input`
(`engine/format/src/ocio/input.rs`), `engine/src/media/inputs.rs`, `ops/input-look.ts`._

In a project with a colour configuration, a video or picture can be read in one of the config's colour spaces instead
of one of the built-in camera interpretations (section 5). It is the same choice, "what was this recorded in", so it
lives in the same places and the same operations take it:

- **One id, told apart by its prefix.** `ocio:<space>` in library/media.json `colour`, a layer's `logPreset` and
  `interpret_media`'s `colour`. Built-in ids never contain a colon, so the two can never be confused. A MOGA from before knows no `ocio:` id: it draws
  such a file by its tags, and its format check refuses a layer whose `logPreset` names one. `interpret_media`
  accepts the space's name, an alias or a role in any case and keeps the space's own name.
- **Which spaces.** Any active space that holds colour and converts to the reference: the inspection's `input` flag.
  A camera's space is often defined one way only (to the reference), which is enough to read files in but not
  `usable` (both ways); data spaces are refused (`ocio/not-input`).
- **What the engine does.** `Config::input(space, working)` gives the space → working program (section 6's GPU
  interpreter), deduped by its texels, and whether it is a camera's: a space whose top code (1,1,1) decodes past 1.5×
  reference white is scene-referred footage, read as codes (code/1023, like a built-in Log camera, so a limited-range
  file is not stretched first) and rolled off with the same `tone_map(LOG_PEAK)` in an SDR output. Any other space
  reads the decoded values as they are. The layer's `logPreset`, `logEnabled` and `logStrength` apply as they do to a
  built-in interpretation. The native engine reads the config from moga.json and its copy, again when its modification
  time changes; an engine that reads no project files (web, stage) is sent `{ op: "colourConfig" }` with the bundle's
  bytes before the interpretations that name its spaces.
- **Stills.** Thumbnails, covers, filmstrips, `look`, reference frames and placeholders are drawn through a 3D table
  baked from the same program (`Input::cube`, 37 points, linear sRGB), so they match the engine within the table's
  interpolation. Their cache key is the config's fingerprint with the space and working space (`ocio-<fingerprint>`),
  so a stale still is never reused after the config, the working space or the choice changes.
- **Resolved once.** Layer override, else the file's choice, else its tags; a space the config no longer has draws by
  the file's tags, never by a guess. `set_project_colour` refuses a config that would leave a file or a TSX layer
  without its space (`ocio/in-use`, naming them), and `reset_project_colour` refuses while any are chosen.
- **What the camera said.** On first import, a camera interpretation read from the file's metadata is kept as
  `detected` beside `colour`, whatever is chosen later, so the library can show both and restore it. When the project
  has a config, the import reads the file in the config's space that draws that camera's curve and gamut: the one
  space whose 13³ look matches the built-in table within 3/255 in sRGB at every point (an interpolation error, never
  the tens of 255ths between two cameras). Matched by what each draws, not by names, which configs write as they like;
  with no match, or more than one, the built-in interpretation stays, because a guess between two is a choice the
  person did not make. A reimport keeps whatever was chosen.
- **In the Studio.** The preview's curve picker and the library's menu list the config's input spaces
  (`project_colour` `inputs`) before the built-in curves, the camera the file's metadata named marked among them, so
  going back to it is one choice; a space the config no longer has still shows as what the file names. A layer's
  `logPreset` field lists the same spaces. The import's notice names both the camera the metadata said and the
  config space it is read in. "Hold for original" shows the file's own colours in the preview only. The web version's
  reference preview draws frames itself, so it is handed the look (`media_look`: its key, whether it reads codes, and
  a config space's table as .cube text) and reads a non-camera space from the decoded picture, as its stills do.
- **Packages and sync.** A package carries a built-in interpretation, never an `ocio:` one (it means nothing outside
  this project). media.json syncs as before, so a second device reads the same choice with the config copy it already
  syncs.

## Backlog (in order)

1. ~~**`render` takes the colour**~~: built (section 2, `ops/engine-render.ts`, #1280).
2. ~~**Decoders read the tags on Apple and Windows**~~: Apple (#1284): AVFoundation applies no colour conversion or tone
   mapping at all. It hands over the decoder's own planes (10-bit `x420`/`x422`, 8-bit `420v`: media.md backlog 9), and
   a clip tagged as anything but sRGB / BT.709 SDR is turned into 16-bit RGBA on the GPU with its own matrix (BT.2020
   non-constant luminance for HDR), its values still in the clip's encoding as ffmpeg's `rgba64le` leaves them, with
   `Picture::colour` from its format description's tags (primaries, transfer) and a PQ clip's peak from its MaxCLL,
   else its mastering display's (`ContentLightLevelInfo`, `MasteringDisplayColorVolume`; from the first frame's
   attachments when the format description has neither, as ffmpeg reads the first frame's SEI). Measured on the Mac
   mini (M2 Pro), 1280×720 test pattern clips made by ffmpeg, a frame drawn into an sRGB frame by `moga-gpu` with
   `--media-backend avfoundation` against `--media-backend ffmpeg` (`moga-media --against ffmpeg` on the decoded
   16-bit frames in brackets): PQ HEVC Main 10 (x265 HDR10, MaxCLL 4000) 59.7 dB (52.3), tone mapped from the 4000
   cd/m² both read; HLG HEVC Main 10 62.7 (52.3); P3 HEVC 8-bit 56.6 (51.8); PQ ProRes 422 HQ 64.3 (52.1). Before,
   AVFoundation turned them into 8-bit BGRA drawn as sRGB: 24.2, 27.5, 30.4 and 24.3 dB from ffmpeg's. SDR clips draw
   byte for byte as before. `engine/colour-check.ts --encoder auto` now also draws every file it writes as footage with
   both backends (section 7 of the script): VideoToolbox's H.264 identical, P3 49.3 dB, PQ 53.7, HLG 51.3, PQ ProRes
   53.8, and its PQ film tone mapped into an sRGB frame from the 9026 cd/m² VideoToolbox wrote 50.7.

   Windows (#1285): Media Foundation reads the clip's primaries, transfer and, for PQ, MaxCLL or the mastering
   display's peak (`MF_MT_MAX_LUMINANCE_LEVEL`, `MF_MT_MAX_MASTERING_LUMINANCE`; an AV1 decoder says them only on its
   output type, after the first frame). A clip in its own colour, or HEVC Main 10, is read by a reader with no video
   processor as the decoder's P010 (else NV12), on the GPU's video engine by the same rules as an SDR clip's NV12
   (`mediafoundation-hw`, copied back from its texture; in software where the GPU does not take it), and handed over as
   those planes (`Layout::Yuv420` for P010 or full range, else `Layout::Nv12`), turned into R′G′B′ on the GPU by
   `yuv.wgsl` as NV12 is (its matrix and range, chroma bilinear from the middle of its four pixels). Until #1526 they
   were turned into rgba64le on the CPU by the same sums, which drew 10-bit and P3 footage 5 to 10 times slower than
   sRGB on BEAR-PC and uploaded 8 bytes a pixel instead of 3. Not the video processor: it would make 8-bit RGB32, and its P010 from the H.264 decoder
   came with its chroma all zero. Plain sRGB clips go through NV12 or RGB32 exactly as before (SDR H.264, AV1 8- and
   10-bit and VP9 frames byte-identical to the build before). Measured on BEAR-PC (1280×720 clips drawn into an sRGB
   frame, frames 15 and 45, PSNR of the Media Foundation frame, decoded on the GPU, against the ffmpeg backend's;
   before the change in brackets; decoded in software with `MOGA_HWDEC=off`, the frames are as far from ffmpeg's):

   | clip                                           | a recording (studio-take) | testsrc2 chart |
   | ---------------------------------------------- | ------------------------- | -------------- |
   | PQ, AV1 10-bit, bt2020/smpte2084/bt2020nc, CLL | 50.8, 50.8 dB (22.8)      | 30.5, 29.6 dB  |
   | HLG, AV1 10-bit, bt2020/arib-std-b67/bt2020nc  | 53.2, 53.2 dB (29.2)      | 33.0, 32.5 dB  |
   | P3, H.264 8-bit, smpte432/bt709/bt709          | 51.3, 51.4 dB (46.5)      | 34.9, 34.7 dB  |
   | SDR, H.264 8-bit, bt709                        | identical                 | identical      |

   The recording is `examples/sample/media/studio-take.webm` re-encoded with each set of tags; turned a quarter (a
   display matrix of 90°), its PQ clip comes out upright, 56.6 dB drawn 405×720. The chart's hard colour edges are
   where the two differ: ffmpeg's `-pix_fmt rgba64le` repeats each chroma sample across its two columns, and the same
   conversion with that rule reaches 38.6 / 41.1 / 44.6 dB. BEAR-PC has no HEVC decoder (Microsoft's extension is not
   installed), so HEVC clips there still go to ffmpeg, and PQ and HLG were checked with AV1. Still open on Windows:
   VP9 in MP4 (Media Foundation does not read its `vpcC` tags, so a PQ VP9 clip is drawn as SDR, as before), and an
   AV1 clip tagged SDR but stored in 10 bits stays 8-bit (its decoder offers the same outputs for both; the bit depth
   is only in the sequence header).

3. ~~**Run the Apple encoder paths** (HEVC Main 10, ProRes, PQ metadata) on the Mac mini.~~ (section 2, measured.)
4. ~~**Tone mapping**~~: built, BT.2390's EETF (section 2, #1281).
5. ~~**Grades in the working space**~~: built (section 4, #1282).
6. ~~**Pictures' own profiles**~~: an ICC profile (PNG iCCP, JPEG, WebP) read on decode, built for BT.709, Display P3
   and BT.2020 with sRGB's or a linear curve (web.md section 10 row 13, #1262). A PNG's cICP and HEIC are still to do.
7. ~~**Content light levels** for HDR10 (MaxCLL, MaxFALL) measured over the film as it is drawn.~~ (section 2, #1283.)
