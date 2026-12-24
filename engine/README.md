# GPU engine (prototype)

MOGA's frames drawn with wgpu by MOGA's own shaders (Parley lays out text), natively and in the browser over WebGPU,
from display lists that `display-list.ts` samples with MOGA's own core. Why, and what it shows: [the
decision](../docs/decisions/gpu-engine.md).

| File                   | What it is                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| `format/`              | The `moga-format` crate: TSX read, printed and checked, and compiled, with no GPU (lib.rs) |
| `format/src/format.rs` | MOGA's TSX source compiled in Rust (oxc): errors, lint, write-back, keyframes, springs     |
| `format/src/eval/`     | Time in Rust: springs, beziers, curves, keys, motion paths; colour tokens, light and dark  |
| `eval-golden.ts`       | The TypeScript core's numbers the Rust evaluation must give back (`fixture/eval/`)         |
| `eval-tokens.ts`       | M3 Expressive's colour tokens in every scheme, as the Rust table (`eval/m3e_colors.rs`)    |
| `src/fonts.rs`         | The stage's `@font-face` faces, found and loaded by the engine itself                      |
| `src/shapes.rs`        | The M3 Expressive shapes, morphed and placed natively (`m3e_shapes.rs` generated)          |
| `format/src/morph.rs`  | Any outlines turned into one another: matched once, blended each frame                     |
| `library/m3e/`         | The M3 Expressive shapes as components of plain paths (`library/m3e.ts` writes them)       |
| `format/src/scene.rs`  | A frame as the engine draws it: boxes, paths, texts, pushes                                |
| `src/lib.rs`           | `Painter`: fonts, text layout and glyph outlines; a frame as GPU primitives                |
| `src/gpu.rs`           | `Renderer`: the pipelines, layers, the RGBA16F working texture and the present             |
| `src/layer_cache.rs`   | Steady elements' layers kept between frames (which are steady: `format/.../steady.rs`)     |
| `src/colour.rs`        | The working colour space; pictures in from their tags, frames out to sRGB, P3, PQ, HLG     |
| `src/shaders.wgsl`     | Rounded boxes (signed distance), paths and glyphs (exact area coverage), layers            |
| `src/pictures.wgsl`    | Pictures and video frames: a box with a picture fitted and clipped inside its border       |
| `src/media/`           | The media seam: pictures, and video by each platform's decoder (AVFoundation, MF, ffmpeg)  |
| `src/bin/moga-media`   | A media backend against the stills renders paint: the right frame for every still          |
| `media-check.ts`       | Makes test clips (H.264, HEVC, ProRes, a turned phone video) and runs `moga-media`         |
| `colour-check.ts`      | Frames, videos and footage in P3, PQ and HLG against the sRGB frame and their own tags     |
| `src/bin/moga-gpu.rs`  | Native, no window: display lists to PNG, with timings                                      |
| `src/web.rs`           | The Wasm build's API: `createEngine(canvas)`, `addFont`, `draw`, `pixels`                  |
| `display-list.ts`      | A composition at a frame as a display list (and what it leaves out, and why)               |
| `frames.ts`            | Writes a composition's display lists and the stage's faces                                 |
| `fonts.ts`             | The faces the stage loads, with family, weight and unicode-range, as faces.json            |
| `ax/verify.ts`         | [Verify GPU frames](../docs/ax/gpu.md), observe work and reduce counterexamples            |
| `compare.ts`           | The same frames from the stage (`moga still`) and the engine: PSNR and diff images         |
| `coverage.ts`          | How much of a set of projects the engine draws                                             |
| `convert-core.ts`      | The JSON → TSX converter, no Node in it: files in through a host, files and bakes out      |
| `convert.ts`           | The converter on the command line: the core over this computer's files, bakes drawn        |
| `convert-pages.ts`     | The pages a code or html element becomes, with what the stage gives them (#1358)           |
| `space.ts`             | The JSON format's space: every prop and way of moving, as dimensions to combine (#1345)    |
| `space-check.ts`       | The converter over that space: silent drops (differential), the stage's word, pixels       |
| `space-known.json`     | The drops known today; `test/convert-space.test.ts` lets the list only shrink              |
| `web/`                 | The page, its server, and `check.ts` (Wasm against native, pixel for pixel)                |
| `fixture/`             | Shapes and text with springs (`film`), Chinese and a device font (`zh`)                    |

## Run it

From source, with nothing between it and the GPU:

```sh
cargo build --release --manifest-path engine/Cargo.toml
engine/target/release/moga-gpu --source engine/fixture/source/film.tsx --out engine/out/film
engine/target/release/moga-gpu --source engine/fixture/source/film.tsx --check   # diagnostics as JSON
node engine/fixture/source/poster.ts && engine/target/release/moga-gpu --source engine/fixture/source/poster.tsx --json --repeat 3
```

When changing how passes share textures, run `pnpm verify:gpu-slots` to [check layer lifetimes](../.agents/skills/verify-gpu-slots/SKILL.md)
with the Rust allocator and TLA+ on a machine with no GPU.

To measure the cost of small layers at 4K, use `fixture/source/cards.tsx`. Each of the 30 cards moves as one
opacity group with two overlapping shapes. Ten also blur. The repeat loop times painting and drawing each frame
through GPU completion, without reading pixels back. Divide 1000 by `framesPerSecond` for milliseconds per frame.
The first traversal separately reports `medianDrawReadMs` including readback. Use a hardware adapter for timing.

```sh
engine/target/release/moga-gpu --source engine/fixture/source/cards.tsx --json --repeat 3
```

Against the DOM stage, through display lists sampled by MOGA's TypeScript core:

```sh
cargo build --release --manifest-path engine/Cargo.toml
node engine/compare.ts engine/fixture film --frames 0,12,36,60,119 --out engine/out
node engine/compare.ts engine/fixture zh --frames 0,30,89 --out engine/out/zh
node engine/coverage.ts examples/*
# the converter over the JSON format's space, not over samples (docs/decisions/tsx-format.md#versions)
node engine/space-check.ts --mode pairwise              # silent drops, every two features together, 30 s
node engine/space-check.ts --mode all --stage --write-known   # each drop confirmed on the stage, the known list
node engine/space-check.ts --pixels --kind rect,text    # each feature alone: the engine against the stage

# the browser build (rust-toolchain.toml at the repository's root pins Rust and adds wasm32; CI's `engine` job runs
# all of this on every PR that touches the engine)
cargo install wasm-bindgen-cli --version 0.2.130   # the version in Cargo.lock
# on macOS, zstd's C needs LLVM's clang and llvm-ar for wasm32 (Apple's ar leaves ZSTD_* undefined at link):
#   brew install llvm; export AR_wasm32_unknown_unknown=$(brew --prefix llvm)/bin/llvm-ar CC_wasm32_unknown_unknown=$(brew --prefix llvm)/bin/clang
#   (scripts/npm-package.ts does this itself)
cargo build --release --lib --target wasm32-unknown-unknown --manifest-path engine/Cargo.toml
wasm-bindgen --target web --out-dir engine/pkg engine/target/wasm32-unknown-unknown/release/moga_gpu.wasm
node engine/web/check.ts --out engine/out --frames 0,60,119 --play 5
node engine/web/serve.ts --out engine/out           # then open http://localhost:5190/?play
# a source compiled and sampled in Wasm, against the native build's PNGs in engine/out/gpu
node engine/web/check.ts --source stdlib.tsx --out engine/out --frames 0,45 --play 5
#   then http://localhost:5190/?source=field.tsx&play
```

Pages (`<Html src="page.html">` or an http(s) URL, no baked `frames`): drawn by an offscreen Chromium on macOS and
Linux, the outside renderer (`src/outside/cef.rs`, [decision](../docs/decisions/gpu-engine.md#browser-content)). It
needs CEF on disk in the layout the `cef` crate wants. On macOS that is `~/code/.cache/cef/<version>/cef_macos_aarch64`
on the team Mac, with its README, and cmake and ninja build its wrapper:

```sh
export CEF_PATH=$HOME/code/.cache/cef/158.0.7+g8900448+chromium-158.0.8127.108/cef_macos_aarch64
cargo build --release --features cef --manifest-path engine/Cargo.toml
engine/target/release/moga-gpu --source engine/fixture/outside/film.tsx --outside cef --out engine/out/outside
cargo test --release --features cef --manifest-path engine/Cargo.toml --test outside_cef -- --ignored
# live, in a window: late pages keep their last frame, the player never waits (counts in its summary)
engine/target/release/moga-play --source engine/fixture/outside/live.tsx --outside cef --vsync --window-scale 1
```

On Linux a `CEF_PATH` that does not exist yet is downloaded there on the first build, and CEF's runtime files are
copied next to the binaries (`engine/target/release`), which find them there. CEF paints headless and in software, with
no display or GPU, so exports are the same bytes every run. CI's `cef` job builds and tests it this way:

```sh
export CEF_PATH=$HOME/.cache/cef/158-linux64
cargo build --release --features cef --bins --manifest-path engine/Cargo.toml
cargo test --release --features cef --manifest-path engine/Cargo.toml --test outside_cef -- --ignored
```

Windows works the same way as Linux: a `CEF_PATH` that does not exist yet is downloaded, and `libcef.dll` and its
files are copied next to the binaries. Building CEF's wrapper there needs cmake, ninja and the MSVC tools (a Developer
PowerShell). CEF paints in software there for now. With a cargo target folder shared between projects, `libcef.dll` lands
outside the binaries' folder and they fail to start (0xC0000135): set `MOGA_CEF_PATH` to the CEF folder. MOGA's page
server and exports then put it on `PATH` themselves, and say when libcef.dll is not found; to run `moga-gpu` by hand,
add it to `PATH` as well.

Without `--outside cef` (or the feature) such pages draw nothing, with a note.

What a page may rely on is [html-pages.md](../docs/decisions/html-pages.md): each `param:<name>` attribute reaches it
at the element's own time as `--name` on `:root` and in `window.moga.params`; `moga.onFrame(cb)` draws the frame asked
for (a promise is waited for in an export); a page with `window.seek` is seeked instead of stepped; `<video>` and
`<audio>` are seeked to `t`. `--unexact` draws every frame again in reverse order and fails on one that differs,
naming its pages (`html/unexact`). `engine/fixture/outside/pages.tsx` shows each; `outside_cef` checks them.

Pictures and video: `moga-gpu --media <project>` reads `image` and `video` items' files from the project's folder,
decoded by this platform's own decoder (AVFoundation on macOS and iOS, Media Foundation on Windows, FFmpeg on Linux: its libraries in process with `--features libav`, or the ones the app carries with `libav-static` and `scripts/linux-ffmpeg.sh`; `--media-backend ffmpeg` to
compare). Whether a backend shows the frame a render shows, for every still, forward and seeking:

```sh
node engine/media-check.ts                    # this platform's own backend
node engine/media-check.ts --backend ffmpeg   # the fallback
```

### Headless rendering on Linux

With no hardware Vulkan adapter, use Mesa’s CPU driver, lavapipe. On Debian or Ubuntu run these commands
from the repository root. The driver file name can include the architecture.

```sh
sudo apt install mesa-vulkan-drivers
driver=$(find /usr/share/vulkan/icd.d -name 'lvp_icd*.json' -print -quit)
test -n "$driver" && VK_DRIVER_FILES="$driver" WGPU_BACKEND=vulkan engine/target/release/moga-gpu \
  --source engine/fixture/source/layers.tsx --from 0 --to 29 --out engine/out/layers
```

Check for 30 PNGs, `00000.png` through `00029.png`. The frame numbers are zero-based and inclusive.
Choose one input. Use `--source film.tsx` with `--from` and `--to` for a range, or `--frames list.jsonl`
to draw the display list supplied in that file. Headless Chromium uses SwiftShader. Use software drivers
for checking pixels and hardware for measuring speed.

### Fonts for standalone rendering

`moga-gpu --source film.tsx --check` and rendering warn with `no-fonts` when text has no usable font source.
The engine reads the stage’s and packs’ fonts when available and the project’s `fonts/fonts.css` beside
the source or under `--media <project>`. Declare a TTF, OTF or WOFF2 file there with `@font-face` and use its
family in `<Text font="My Family" … />`. An explicit `--faces faces.json` replaces automatic discovery.
Installed fonts are opt-in with `--device-fonts`. The default `--no-device-fonts` keeps renders portable.

Colour ([the decision](../docs/decisions/colour.md)): `--colour p3|pq|hlg` draws frames in Display P3 or HDR (16-bit
PNGs tagged with cICP; with `--encode`, HEVC Main 10 or `--codec prores`, tagged, HDR10 metadata on PQ); `moga-play
--hdr` presents on an EDR / scRGB surface. `node engine/colour-check.ts` checks all of it against the sRGB frame.
