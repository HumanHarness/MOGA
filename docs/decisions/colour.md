# Colour: the engine's working colour space

Date: 2026-12-12 · Status: built on the `feature/wgpu` branch for the engine (preview and export); which blending a
project gets by default waits on an A/B decision (section 3). Terms are in [GLOSSARY.md](../../GLOSSARY.md).

How MOGA's own wgpu engine handles colour from the moment a picture, clip or colour enters a frame to the moment the
frame leaves for a screen, a PNG or a video file. The Chromium route is not changed and will not be: the engine
replaces it, so colour work goes to the engine only. The engine is [gpu-engine.md](gpu-engine.md); decoding and
encoding are [media.md](media.md). Code: `engine/src/colour.rs` (the maths, tested against BT.709, BT.2087 and
BT.2408), `engine/src/colour.wgsl` (the same on the GPU, its matrices written by `colour.rs`), the present pass in
`engine/src/shaders.wgsl`, the picture pass in `pictures.wgsl`, the Y′CbCr pass in `encode/nv12.wgsl`.

## 1. One working space: linear light on sRGB's primaries, unbounded

<a id="working-space"></a>
_Accepted; built._

Every frame is drawn into RGBA16F textures holding **linear light on BT.709 / sRGB primaries (D65), unbounded**
(scRGB): 1.0 is SDR reference white (203 cd/m², BT.2408), a colour outside sRGB has a negative component, a highlight
past reference white is over 1. Premultiplied.

- Why sRGB's primaries and not BT.2020's: a document's colours (CSS, tokens) are sRGB, so they need no conversion and
  today's frames stay bit for bit what they were; macOS EDR (`extendedLinearSRGB`), Windows (scRGB) and Vulkan
  (`EXTENDED_SRGB_LINEAR`) all take exactly this space on a 16-bit float surface, so the preview window needs no pass
  of its own; and blending is linear in light, so the primaries it happens in change nothing for normal blending
  (multiply and screen do differ slightly, as in every editor).
- Why unbounded: Display P3 and BT.2020 colours and HDR highlights pass through every layer, blur and blend and are
  only clipped where the output cannot show them.
- Why 1.0 at 203 cd/m²: the graphics white of an HDR film (BT.2408), so titles and UI land where HDR mastering puts
  them, and SDR content needs no scaling.

How values are held depends on the blending (section 3): under browser blending (the default) the working texture holds
the same values sRGB-encoded, mirrored about 0 as CSS Color 4 extends sRGB, so nothing outside [0, 1] is lost; under
linear blending it holds them linear. The present pass converts to the output either way.

## 2. In from the source's own tags, out to the target's space at the end

<a id="in-and-out"></a>
_Accepted; built for the ffmpeg decoder, the ffmpeg encoder and Apple's encoder (compiled, not yet run); the Apple and
Windows decoders still treat every clip as SDR._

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
display); SDR outputs clip highlights at reference white. Tone mapping HDR footage into an SDR film is not done yet
(backlog).

**Video.** The encode pass (`encode/nv12.wgsl`) applies only the matrix (BT.709's; BT.2020 non-constant luminance for
HDR) and limited range, into NV12 (8-bit 4:2:0), P010 (10-bit 4:2:0) or P210 (10-bit 4:2:2), the planes every hardware
encoder takes (`encode::Layout`). HDR and ProRes are always 10-bit; `--10bit` makes an SDR HEVC 10-bit; H.264 refuses
HDR. ProRes is 422 HQ in a .mov. PQ files carry HDR10's mastering display (P3-D65, 1000 cd/m², 0.0001 black), and
their content light levels as unknown (0) rather than guessed. ffmpeg: libx265 Main 10 with `hdr10=1` and
`master-display`, `prores_ks` profile 3. Apple: VideoToolbox HEVC Main 10 on `x420` buffers, ProRes 422 HQ on `x422`
(the ProRes engine where the chip has one, else Apple's software encoder), the tags and
`MasteringDisplayColorVolume` set on the session and the pixel buffers.

**The preview window.** `moga-play --hdr` asks for an RGBA16F surface and presents the working space as it is
(`extended-linear`); on macOS the layer is told it holds extended linear sRGB with EDR on, so wide-gamut colours and
HDR highlights show where the display can. Without `--hdr`, or with no such surface, the window is 8-bit sRGB.

Measured (lavapipe, `engine/colour-check.ts`):

- Every default frame is unchanged: 84 PNGs of four fixtures, browser and linear blending, and a 60-frame H.264
  export are byte-identical to before.
- `film.tsx` drawn as P3, PQ and HLG PNGs and converted back to sRGB with the standards' own formulas lands within
  1.5 levels of 255 of the sRGB frame.
- The P3, PQ, HLG and ProRes files, decoded by ffmpeg with the matrix they are tagged with, match the engine's own
  16-bit PNGs at 46–54 dB (HEVC 8-bit P3 46 dB, H.264 SDR 47 dB): matrix, range and bit packing are right.
- Footage: a PQ clip drawn into an sRGB frame comes out at 39 dB against the original (8.9 dB before, when its PQ values
  were shown as sRGB); HLG 42 dB, P3 45 dB, ProRes PQ 40 dB, SDR 44 dB.

## 3. Blending: the browser's way by default, linear light per project (A/B pending)

<a id="blending"></a>
_Proposed. Both are built (`gpu::Blend`, `moga-gpu --linear`); the default is the open question._

Blending in linear light is physically right: light adds up, colours meet without dark fringes, a blur of a light
source keeps its energy. Browser blending (on sRGB-encoded values) is what the DOM stage, Figma and After Effects' default
do, and what MOGA's films are designed on. Measured on the same frames:

- `examples/sample` (el-ch1, el-ch2, el-panel-compare, every 30th frame): 0.00–0.09 levels of 255 apart on average.
- A field of half-transparent stars on navy: 8.3 levels apart on average, 59 at most; the translucent stars are
  much brighter in linear light (`ab-field-stars.png`).
- Blurred dark text on a light ground: 3.3 on average, 56 at most; it lightens and thins in linear light
  (`ab-blur-text.png`).

The proposal: browser blending stays the default, so no project changes look, and a project chooses linear light
(a `meta` field, when the document carries it). The person decides after the A/B.

## Backlog (in order)

1. **The blending default** (section 3), after the person sees the A/B.
2. **`render` takes the colour**: `encode.colour` (`sdr`, `p3`, `pq`, `hlg`) on the engine route, which a Chromium
   render refuses; ProRes through the engine route.
3. **Decoders read the tags on Apple and Windows**: AVFoundation into 16-bit half float (`kCVPixelFormatType_64RGBAHalf`)
   with its tags passed through, Media Foundation the same; checked on the Mac mini against the ffmpeg backend.
4. **Run the Apple encoder paths** (HEVC Main 10, ProRes, PQ metadata) on the Mac mini.
5. **Tone mapping** HDR footage into SDR outputs (BT.2408's EETF, or ITU-R BT.2446), A/B first.
6. **Grades in the working space**: `<Grade>` works on sRGB display values clipped to [0, 1], so HDR highlights under
   a grade are clipped; a LUT stays display-referred.
7. **Pictures' own profiles**: a PNG's cICP or iCCP and a JPEG's or HEIC's ICC profile read on decode.
8. **Content light levels** for HDR10 (MaxCLL, MaxFALL) measured over the film as it is drawn.
