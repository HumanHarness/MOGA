# Handoff: D3D12 vs Vulkan pixel difference in shaders.tsx (HumanHarness/MOGA#2280)

## Goal

`engine/fixture/source/shaders.tsx` drew up to 118/255 differently on D3D12 (DXC) than on Vulkan (BEAR-PC, RTX 3090).
The person approved changing the noise pattern of Dissolve, FilmGrain and Glitch to fix it (decision in the project thread).

## Root cause (established, don't re-investigate)

The hash shared by `engine/library/shaders/{dissolve,film-grain,glitch}.tsx`,
`fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); fract(p.x * p.y)`, turns a last-bit rounding difference
between the two backends' compiled code (e.g. a fused multiply-add) into a completely different value near a fract
wrap. All pixels off by >2 were in those three cards. See the cause comment on #2280.

## State

- Repo HumanHarness/MOGA, base branch `feature/wgpu`, work branch `claude/project-thread-r9town` (pushed), head `354a71e7`.
  No PR yet.
- Fix: an exact float hash `hash(vec3 whole numbers) -> 0..1`: every value a whole number below 2^24 kept mod the
  prime 4091 (affine map *1031+17, then cube, both one-to-one mod 4091), so FMA/reordering cannot change it; plus
  `wholeDiv(a, b)` (exact floor(a/b)) for film-grain's cells and glitch's bands, which feed the hash. Seeds are taken as
  `floor(uSeed)`. Pixelate was reverted to the original (BEAR-PC showed it never differed by more than 1).
- `cargo test --features compile --lib every_shader_preset` in `engine/format` passes.
- Measured on BEAR-PC (moga-gpu built from PR #2263 head c4496496 = static DXC; only the .tsx files swapped, no rebuild):
  - BASE: frames 0/10/20/30 max diff 1/30/114/118, pixels >2: 0/7/59/25.
  - First fix (mod-289 hash, commit c5797226): max diff 1 on all four frames, 0 pixels >2, BUT film grain showed a
    honeycomb repeat (cells 17/34 apart correlate ~0.6) since 289 = 17^2. Replaced by the mod-4091 hash.
  - Second fix (354a71e7): CPU check shows 4091 distinct levels, autocorrelation peaks ~0.03-0.05 (old fract hash had a
    0.8 peak; mod-289 had 0.6). A BEAR-PC re-run (D3D12 vs Vulkan table + repeat check + side-by-side crops into
    `D:\code\moga-2280-out\fix2\`) was started via Remote Control and may or may not have finished; check that folder.

## Update 2: BEAR-PC passed (max diff 1 on all frames, no repeats). Draft PR https://github.com/HumanHarness/MOGA/pull/2295 opened. Remaining: light/dark before-after artifact (crops in D:\code\moga-2280-out\fix2\), CI, merge.

## Next steps (original)

1. On BEAR-PC (worktree `D:\code\moga-2280`, build at c4496496): if `D:\code\moga-2280-out\fix2\` is missing, check out
   `engine/library/shaders` from `origin/claude/project-thread-r9town`, render shaders.tsx frames 0,10,20,30 with
   `WGPU_BACKEND=vulkan` and `dx12` (`WGPU_DX12_COMPILER` unset), confirm max diff <=1 and no repeating grain.
   Respect any fresh `BEAR-PC-BUSY` marker from another task; write your own while running, remove it after.
2. Project rule: UI/look changes get before/after images (light and dark) in an artifact; add BASE vs FIX crops of the
   three cards.
3. Open a draft PR into `feature/wgpu`, title `engine: Draw the shader presets' noise alike on every GPU`, body with
   the attribution lines, `Closes #2280`, the table above, `## Design record` (None: preset shader text only), and note
   the changed look for existing projects (approved by the owner).
4. Follow-up (separate PR, ask first, it changes looks): the same fragile hash (and `fract(sin(..)*43758.5453)`) is in
   ~15 files: `engine/library/footage/footage-shot.tsx`, `engine/library/backgrounds/*`, `examples/*` copies.

## Gotchas

- D3D12 only starts with PR #2263 (static DXC); without it FXC fails on the picture shader.
- Shader text is WebGL 1 GLSL (naga parses it as GLSL 450); presets stay WebGL1-valid, so no uint/bit ops.
- Avoid `mod()` and `/` feeding a floor/fract/step in these hashes: naga writes mod as x - y*floor(x/y) and GPU
  division is approximate; use multiplication by an exact reciprocal literal, as the hash does.

## Update (after handoff was written)

- BEAR-PC renders of 354a71e7 had not run yet: PR 2284's task held the BEAR-PC-BUSY marker. The Remote Control session
  there kept waiting (up to ~2 h) and will write results to `D:\code\moga-2280-out\fix2\` (hash stats already in
  `hash.txt`).
- Exact-integer check of the mod-4091 hash (960x540 cells): strongest repeat 0.04 (mod-289 was 0.88, true random 0.02).
- Remaining weakness: y is added to the per-column state, so column x' is column x shifted whenever their states
  differ by a constant (~26% of column pairs overlap somewhere in 1080p; only 4 of 959 neighbouring pairs within 20
  cells). Probably invisible, but a cheap fix is to hash each coordinate on its own chain first and then combine:
  `h = mixIn(mixIn(mixIn(0, H(x)), H(y)), H(z))` with `H(v) = mixIn(mixIn(salt, lo), hi)`, so a shift in state no
  longer maps to a shift in y. Re-check D3D12 vs Vulkan and repeats after any hash change.
