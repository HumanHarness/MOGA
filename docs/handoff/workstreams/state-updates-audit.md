# Handoff: audit unnecessary state updates in Studio (signal written in effect / body)

Ask (VeReach): find state management in Studio (HumanHarness/MOGA, `feature/wgpu`) that causes needless updates and hurts performance, including nsh's debug warning "a signal was written in an effect / a component body" (~31 at startup on the Mac mini). Fix the root causes in a general way and measure before/after. The drag-indicator and cancel work belongs to another thread, so leave it alone.

## State: investigation done, no fixes written yet

Branches pushed (WIP, investigation only, **do not merge**):

- `HumanHarness/nsh` `claude/project-thread-dvf7ze`: a debug-only probe in `crates/nsh-core/src/reactive.rs` + `crates/nsh-js/src/reactive.rs`
  - the warning now prints the JS stack (`Host::site()`, via `JS_NewError().stack`)
  - `NSH_PROBE_WRITES=<file>` appends every write made inside an effect or body as `kind \t changed(0/1) \t stack`. When there is no JS stack, it logs a Rust backtrace filtered to `nsh_*` frames.
  - Keep `Host::site()` and the stack in the warning: that part is worth upstreaming as its own small nsh PR (core: name where a signal was written). Drop `probe_write` before merging.
- `HumanHarness/MOGA` `claude/project-thread-dvf7ze` (based on `origin/feature/wgpu` f876b950): `studio/test/zz-warn-probe.test.tsx`. It starts the desktop Studio headless (`platform: 'macos'`, which is required: without it the phone layout runs), then plays, opens the layer-effect palette, types, and opens Search. Delete this probe or turn it into a real perf test.

Data: `/mnt/project-files/handoff/state-audit-data/` holds the raw write logs (w1.tsv, w2.tsv), the summarizer scripts (summ.py, agg.py: map `bundle.js:L:C` with `nsh symbolicate`) and js-sites.txt.

## How to reproduce (Linux cloud box)

1. `cd nsh && cargo build -p nsh-cli` (debug: the warnings only appear in debug builds).
2. MOGA: `pnpm install` (needs `cargo install wasm-bindgen-cli --version 0.2.130 --locked`, then `node scripts/format-wasm.ts`). Linux also needs `apt install libasound2-dev` for moga-native.
3. Set up the project: `cp -r examples/tobs /tmp/proj && cp engine/fixture/source/layers.tsx /tmp/proj/compositions/`, then `MOGA_FILE_MANAGER=off node cli/moga.ts serve --project /tmp/proj` (port 8790).
4. `cd studio && NSH_PROBE_WRITES=/tmp/w.tsv ~/nsh/target/debug/nsh test -v test/zz-warn-probe.test.tsx` (about 1 to 2 minutes once built).
5. Source map: `nsh build test/palette-effects-entry.tsx -o /tmp/nb`, then `python3 agg.py /tmp/w.tsv` (it reads /tmp/nb/bundle.js.map).

## Findings

- Headless reproduces **31 warnings**, the same number as the Mac mini (22 JS sites and 9 with no JS stack).
- The warning fires **before** the equality check, and only once per signal. Many hits are no-op writes (`set(null)` when the value is already null) and cost nothing. Only writes that actually change a value re-run the graph. Over a whole session (startup, play, effect palette, typing, Search) there were about 72 writes inside runs, and about 47 of them changed a value. So the warnings are mostly a one-time startup cost, not a steady drain.
- **Largest group, inside nsh itself:** `nsh_base::resizable::panel` (`ResizablePanel::view` closures #4 and #5, `ResizablePanelGroup::view` closure #1), through `GroupContext::edit`. That is 19 body writes and 18 effect writes that change values, all at startup and on prop changes. Fix this in nsh (the fork): register the panel with the group outside the body and effect, or derive it with a computed. That needs an nsh PR and a bump of the pin in `studio/ext/moga-native/Cargo.toml`.
- **JS sites in Studio**, by pattern:
  1. _Reset X when Y changes_, done with `scopeEffect(() => { y(); x.set(init) })`. Sites: visibility.tsx:137 (`cleared` on head), feedback.ts:547 (`writing`/`draft` on active), note-detail.tsx:239 (`following`/`followUp`), preview.tsx:447 (`confirming`/`wrote`). Fix: make them `scopedLinked(() => { y(); return init })` (the helper already exists in scope.ts). feedback's `sayInput.clear()` stays as an imperative effect.
  2. _Clear synchronously, then fetch async_: missing.tsx:54, media-state.ts:94, pins.ts:28, palette.tsx:556 (element search: `set([])` builds a new array every time, so it always counts as a change). Fix: keep the async result keyed (`{key, value}`) and derive the shown value with a computed that compares the key, or at least write a shared frozen `EMPTY` constant so the write becomes a no-op.
  3. _Derived values written from an effect_: compare.tsx:119 (`compareLength`) should be a `scopedComputed`. preview.tsx:123 `regionNow.set({})` runs on **every playhead change** and builds a new `{}` each time, so it re-runs dependents on every frame during playback. This is likely the one site with a real runtime cost: make it a computed, or use a frozen EMPTY. preview-stage.ts:425 (`followed`) and :448 (`stageHtml`) are async and mostly fine.
  4. _Measure or report upward_: palette-results.tsx:129 (`props.onColumns(cols())` in an effect: the parent should read a computed instead), ui/keyboard-lift.ts:16 (`lift.set(0)`: a no-op on desktop), guide.tsx:816 (`GuideLayer` registers into `layers` in an effect; use onMount or cleanup registration), splash.tsx:56.
- Not covered yet: real playback cost. Headless has no stage, so the playhead does not move. Measure on the Mac with Studio's own probe (`studio/perf.ts` `tick()` counts, `moga.perf.last`) and with `nsh test --trace`/`workCounts()` (mountItems, commits) before and after.

## Next steps

1. In MOGA, on a topic branch from `feature/wgpu`, fix patterns 1 to 4 (start with preview.tsx:123 regionNow, palette.tsx:556, compare.tsx:119). Re-run the probe: the target is 0 JS warnings, with `workCounts()` and the warnings count recorded before and after in the PR.
2. In nsh (the fork), fix the ResizablePanel/GroupContext writes. Upstream the `site()` stack in the warning. Bump the pin with `node scripts/setup-nsh.ts`.
3. On the Mac mini, check the startup warnings go 31 → ~0 and record perf.ts tick counts during playback. Coordinate with the drag-indicator thread, which also uses the Mac mini.
4. Project rule: after each optimization, say which part changed and why.
