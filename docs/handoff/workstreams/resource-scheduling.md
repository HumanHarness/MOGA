# Handoff: unified resource scheduling and budgets (MOGA)

Repo: HumanHarness/MOGA, base branch `feature/wgpu`. Tracking issue #2100 (sub-issues #2101–#2105).
Survey doc: https://claude.ai/artifact/VK6Z6UvPBjQGyy6YEoBNYS. Design record: `docs/decisions/resources.md`.

## Done (all merged into feature/wgpu, nothing unpushed)

- #2108 sched lint (`scripts/sched-lint.ts`, baseline `design/sched.json`, may only go down; `pnpm design` tightens).
- #2115 one disk total for caches (`ops/disk-budget.ts` `cacheTotal`, `KEEP_ORDER`, `within`, `noteHeld`).
- #2119 device-wide memory ledger (`ops/memory-ledger.ts`, files `<MOGA home>/memory/<pid>.json`).
- #2121 lint knows `ledger` account (`engine/src/memory.rs`).
- #2143 borrowing by priority class (`holdMemory(cost, { class, giveBack })`, 0.25 GiB `now` reserve).
- #2146 export encoder ffmpeg below drawing thread (`moga_cpu::spawn`).
- #2258 Studio native process (preview "window") in the device ledger (`engine/src/memory/device.rs`; stage prop `memory`; `later` and window-past-UI_GIB counting in `countedMiB`). Plugin thread builds named Charges on `Ledger::shared()`.
- #2260 cores by share (`ops/cores.ts`: keep max(2, n/8), split rest over 2 places; `cores` in ledger files; `moga-gpu --threads`; speech `MOGA_SPEECH_THREADS`; speech ffmpeg EcoQoS opt-out via `placeChildren`). BEAR-PC quiet run: play+export+transcribe both done ~47 s vs ~52 s; 7 threads chosen.

## Open work

1. **#2103 share by CPU structure (user asked for it to be dynamic).** Count physical performance cores (and SMT, E-cores) instead of logical threads; transcription stays ~1.4x slower beside an export even with its cores free (shared physical cores/cache/bandwidth). Plan: (a) measure on BEAR-PC: export alone and beside a transcription at --threads 2..12, MOGA_SPEECH_THREADS 4 and 2, P-core affinity at 6/7; topology via GetLogicalProcessorInformationEx; (b) choose the formula from where curves bend; (c) implement topology probes per OS in `ops/cores.ts` (macOS `sysctl hw.perflevel0.physicalcpu`, Linux `/sys/devices/system/cpu/*/topology` + `cpu_capacity`, Windows EfficiencyClass), cached; (d) re-measure, then repeat on Mac mini. A feedback loop (like `places` busy share) only if data shows (c) is not enough; thread counts are fixed at job start.
2. **#2104 VRAM ledger: measure first.** On Windows `places::fits` already uses DXGI usage/budget (covers all processes). Measure dedicated usage vs budget on BEAR-PC (4 and 8 4K clips in moga-play, seek-heavy, <Html> pages; sample 250 ms) and Mac mini (Metal currentAllocatedSize vs recommendedMaxWorkingSetSize). Build the ledger (design in the #2104 issue comments) only if usage nears budget.
   - **Result (BEAR-PC, RTX 3090 24 GB, measured):** peak dedicated use stays at or under 28% of the 23 GB budget even with 16 4K clips; no demotion, and hardware-decode places were never refused for memory (frame drops come from the decoder, not VRAM). **Do not build a separate VRAM ledger yet.** Fix instead: `places::fits` estimates ~0.15 GB per 4K clip but ~0.55–0.7 GB is measured, so count decoder surfaces + textures in the estimate, re-check the budget during playback (not only at place time), then retest on a ~8 GB GPU. Mac mini side not measured. Raw data: `D:\code\vram-2104\raw` on BEAR-PC.
3. #2102: engine children (moga-gpu etc.) do not yet write their own holdings; the parent borrows for them.

## Machines and measurement

- BEAR-PC (i5-12600KF, 6P+4E, 16 threads). Scripts and data: `D:\code\cpu-compete-1219` (`runs-baseline`, `runs`, `runs-2260`, `runs-2260-quiet`, `cmp*.py`, `after.py`, `all.py`); worktree `D:\code\worktrees\moga-cpu-compete`.
- Before using a machine: no other `D:\code\BEAR-PC-BUSY-*.txt` marker, check E-core load and run queue are quiet (Edge, security software, Defender, rustc made earlier runs unusable); place your own marker; remove it in a finally block; kill only your processes; never open folder windows.
- A Remote Control session on BEAR-PC from this thread had the VRAM run (#2104) and the topology/threads sweep (#2103) queued; check `D:\code\vram-2104` and `D:\code\cpu-compete-1219\runs-topology` for results, and that no marker of ours is left.

## Gotchas

- `gh` porcelain is blocked here; use `gh api`. Merges via `gh api -X PUT .../pulls/N/merge -f merge_method=squash`; ready via `.../pulls/N/ccr/ready_for_review`.
- Web build aliases `ops/ffmpeg.ts` to `web/src/ffmpeg.ts`: new exports need a stand-in there.
- `test/lists/fast.txt` must stay sorted; new `ops/*.ts` modules need a DP in `design/axioms.json`; DP1 files (e.g. `ops/speech/runtime.ts`) may not import DP4 (`ops/cores.ts`).
- Run tests with `node --import ./test/home.ts --test ...` (isolated MOGA home); without it the device ledger reads your real ~/.moga.
- User's merge bar: CI green, measured on a real machine, TLA/monkey tests with no gaps where they apply.
