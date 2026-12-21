# Noise seeds

The Rust format tests cover engine/format/src/eval/keys.rs and engine/format/src/format.rs.
At the representable time midpoint of a linear segment with opposite, equal-magnitude
values, the sample is zero. No tolerance applies to neighbouring times or authored values.
The tests inspect the uniforms of engine/library/shaders/film-grain.tsx and
engine/library/shaders/glitch.tsx before conversion to float32. The WebGL monkey also
exercises engine/library/shaders/dissolve.tsx.

From the repository root, run `node formal/noise/check.mjs` with Java and the cached TLC jar.
Set `JAVA_TOOL_OPTIONS=-XX:ActiveProcessorCount=1 -Xmx128m` for a single processor.
Normalise checks the ten shifts for all nonzero binary32 exponents. Noise assumes the
existing hash returns a value in [0, 1) and checks every possible signed offset, including
the integer fast path. At the minimum grain size, a 32768 pixel extent takes 65536 cells.
The model bounds the inputs to the hash. It does not prove that hash outputs are unique.

Install the project’s Chromium with `pnpm exec playwright install --only-shell chromium`.
Run `MOGA_FILE_MANAGER=off node formal/noise/monkey.mjs`. The shared web launcher
uses Playwright’s matching headless shell. To pick another executable, append its
absolute path or set `CHROMIUM`. The argument takes precedence. Launch and replay
share a 120-second deadline. An exception, timeout or incomplete result fails the
command. The browser closes on success or failure.

The replay reads the preset fragments directly and uses WebGL 1
on SwiftShader. A 64 by 32 image has constant green for grain measurements and a red
ramp to show horizontal shifts. A collapsed grain loses levels or produces runs of
identical neighbours. The limits allow 100 tied pairs out of 2016 and require 200 of
256 levels, leaving room for normal 8-bit quantisation. Integer samples use the previous
seed expression as a control. Fractional samples include a ramp through zero.

Each of 2295, 4091 and 0x354a71e7 drives 64 operations selected from preset, seed,
parameter edges, size and rate, seek and return, redraw, release and recreate, and
a sampled linear seed keyframe. Each step compares repeated draws byte for byte.
The test checks deleted WebGL handles. It does not exercise TSX interpolation,
native allocation, driver memory reclamation or D3D12 versus Vulkan parity.

The seed reaches the shader as a float32. Values that round to the same float,
subnormal values flushed to zero and hash collisions can select the same pattern.
