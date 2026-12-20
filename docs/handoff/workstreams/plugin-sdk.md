# Handoff: MOGA plugin (extension) SDK + UAT market leftovers

Thread: "收尾 UAT 素材市场并做插件 SDK". Repo: HumanHarness/MOGA, target branch **feature/wgpu** (never main). All work is pushed; nothing local-only.

## Merge rule from the owner (VeReach)

Merge when: GitHub CI green + tested on a real device + formal (TLA) / monkey / seeded tests cover it with no unhandled edge case. Extensions stay behind Settings → General → "扩展插件（实验性功能）", default off. Production deploys still need explicit approval.

## Done (merged into feature/wgpu)

- #2159 test false-positive fixes (memory in use via vmmap on macOS). #2271 fixed the type break it caused.
- #2134 extension manifest + per-project grants + one check in registry.run (TLA model formal/extension/Grant.tla, seeded tests).
- #2135 extension panel in Studio (wind controller).
- Resource ledger: #2143 (Node holdMemory(cost,{class,giveBack}), parent borrows for guest) and #2258 (native Ledger::shared(), device "window" holding) are merged by the resource thread.

## Open PRs, in merge order (all draft, stacked)

1. **#2131** design doc (docs/decisions/tool-panels.md §11). Base feature/wgpu, clean. TODO before merge: update to the owner's decisions — high freedom; free drawing behind the experimental toggle; network allowed with listed domains + consent; grant once per extension for all projects (can disable per project); three tiers: manifest nodes + draw-list controls (safe, cross-platform) / NSH free-drawn view (experimental, in-process: a native fault takes the Studio down) ; Caddis lessons (see issues below).
2. **#2148** free-drawn NSH sandbox view (+ plugin network proxy fix: plugin requests go through MOGA, allowed domains only, no redirects, MOGA's own local service refuses them). Base now feature/wgpu. State: **dirty** again (feature/wgpu moved) and the `evidence` check fails: it needs Studio screenshots uploaded with `pnpm evidence:publish` (public media.botharness.ai — owner approved uploading on a decision card). Screenshots must be taken in the desktop Studio on the Mac mini. NSH pin in studio/ext/moga-native/Cargo.toml was aligned to 714e798 (Cargo.lock updated); NSH API unchanged between fb1e84e and 714e798 for engine/macos crates.
3. **#2152** view adds elements + render nodes; examples: camera handheld shake, aurora node. Base = #2148's branch. Needs evidence screenshots too.
4. **#2155** speed-curve (ease) example. 5. **#2199** ComfyUI panel (tested only against a mock server; real ComfyUI untested; panel is macOS-only).
5. **#2268** multi-pass shader filters, bloom (#2253). Base feature/wgpu. Remaining: speed on BEAR-PC, bundled textures. "unstable" = CI was still running.

### How to land a stacked PR after its base was squash-merged (avoid the trap I hit)

On the child branch: `git merge <old base head>` (resolve), then `git merge <squash>^` (the base branch commit right before the squash), then `git merge -s ours <squash>`, then `git merge origin/feature/wgpu`. Verify `git diff --name-only origin/feature/wgpu..HEAD` ⊆ the child's own files before pushing. Doing `-s ours` on the squash without first merging `<squash>^` silently drops other people's commits. Retarget the PR base to feature/wgpu (`gh api -X PATCH repos/HumanHarness/MOGA/pulls/N -f base=feature/wgpu`). Pre-push hook runs full `pnpm check` (~20–30 min).

## Issues opened (post-1.0)

Under #1411: #2253 multi-pass (in progress, PR #2268), #2254 `moga extension check`/pack with file:line:col, #2255 other frames / stateful + snapshots, #2256 porting guide for agents, #2257 stage handles for position params. Under #1405: #2250 draw-list custom controls (safe cross-platform tier), #2252 publisher marker on extension nodes. (#2246–#2249, #2251 closed as duplicates.)
Next per owner: #2253 finish → #2254 → glow/examples; 2D physics plugin; real ComfyUI test (BEAR-PC runs ComfyUI, port-forward to Mac).
Resource follow-up: each NSH sandbox view takes a named Charge on moga_gpu::memory::Ledger::shared() (asked while visible, later when hidden, give-back tears down the view); guest processes borrow via holdMemory from the Node host; 256 MB cap across extensions.

## UAT market (#1879) leftovers

- UAT auto-deploy follows feature/wgpu (#2110/#2111). Cloud-sync thread is doing 3-device acceptance on UAT; tell it before deploying.
- moga-site PR #127 (UAT market links to uat-app) is open, NOT merged: merging main auto-deploys production motioncn.dev → needs owner approval.
- Publishing @moga/uat-orbit-project 1.1.0 (pure TSX) to UAT Hub waits on the owner's staff sign-in on the Mac mini: `MOGA_HUB_URL=https://uat-hub.trymoga.app MOGA_HOME=$HOME/.moga-uat node /Users/doodlebear/code/moga-uat-1879/cli/moga.ts hub-sign-in --wait`. Then rebuild/publish the four layer examples (depend on #1961, decision card to merge it is unanswered) and run the full flow: search → category → WebGPU/video fallback preview → params → download/open → desktop Studio keyframes. Web Studio cannot preview TSX compositions yet (web.md row 18).
- Local service origin check is fixed by #2191 (re-tested in WebKit/Chromium); preview-URL key is another thread.

## Design page

Artifact "MOGA 插件设计": https://claude.ai/artifact/BHCznDzqUzThyqCYwmM6uP
