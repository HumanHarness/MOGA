# Handoff: MOGA cloud sync (#2041–#2054)

Repo: HumanHarness/MOGA. Integration branch: `feature/wgpu` (UAT auto-deploys from it after green CI; check `https://uat-hub.trymoga.app/v1` → `sha`). Production: never deploy without the person's explicit go (see "Approved decisions" below for what is now approved).

## State on 2026-12-20

### Merged into feature/wgpu (done)

#2062, #2075 (#2043), #2098 (#2044), #2120 (#2045), #2132 + #2171 (#2046), #2153 (#2047), #2151 (#2048), #2160 (WebP), #2190 (#2050), #2185 (#2052), #2220 (key order), #2213 (#2051 sync status + `sync_state`), #2261 (#2049 large projects), #2281 (rejoin after re-added to org, part of #2042).

### Fix branches, PR NOT yet opened (backup bundles of all three in /mnt/project-files/handoff/<name>.bundle, created from origin/feature/wgpu..branch) (next agent: open draft PRs → independent review → merge when CI green)

FINAL STATE (2026-12-20 ~07:50 UTC): `claude/project-thread-uh71ld-sync2` is on the remote (WIP, pushed with a one-time `--no-verify` the person approved; 7 tests fail, listed below). `orgfix` (head 8cb6dfd93) and `stream` (head dcc116ecd) are NOT on the remote: their pre-push check passes format, lint, types, engine and tests, but the render tests fail in this fresh worktree because `engine/pkg/moga_gpu.js` (the wasm build) is missing — an environment gap, not these changes. Restore them from the bundles (updated to those heads): `git fetch /mnt/project-files/handoff/<name>.bundle claude/project-thread-uh71ld-<name>:claude/project-thread-uh71ld-<name>`, build the engine wasm pkg on that machine, then push normally.

1. `claude/project-thread-uh71ld-sync2` (5 commits) — live sync fixes. **NOT on the remote: the pre-push check failed.** The commits are saved as a git bundle: `/mnt/project-files/handoff/sync2.bundle` (`git fetch /path/sync2.bundle claude/project-thread-uh71ld-sync2` on top of origin/feature/wgpu at the time, 5220c7593-ish). Failing tests to fix first (regressions from this branch, likely the new `ignored`/fence answer or `FileStamps.saw` interacting with leases and asks):
   - test/live-agent-attribution.test.ts:105 (run/person change after the run lost its lease: "the person's edit reaches the room" never true)
   - test/live-agent-handoff.test.ts:44, :273, :291, :559 (home killed after taking the ask; asker sees home leave and return; lease ending without hello; give up on a cut-off home)
   - test/live-first-join.test.ts:60 (first upload into a room filled meanwhile is refused)
     Fix those at the root, re-run them with `node --import ./test/home.ts --test <file>`, then push and open the PR.
   - Room answered nothing to a change at/below its fence for that copy id (`hub/room.ts` ~234) → copy waited `ANSWER_MS` 60 s → the ~68 s reconnect seen on UAT after a force-kill. Room now answers `{t:'ignored', seq, fence}`; hello answer carries `fence`; copy renumbers past it and resends. Room.tla gains Twin/TwinSilent (`NoWait`).
   - New `ops/live-steps.ts` step log (`sync.state/hello/joined/change/answered/ignored/timeout/refused`, numbers and relative paths only).
   - Join's own writes (moga.json) no longer listed as pending while refused (`FileStamps.saw`).
   - `e2ee_unlock` triggers held files at once (`seal.ts keySaved`).
   - One access refusal per socket in the rejoin backoff.
   - Gaps: which UAT route raised the fence is unconfirmed (likely two processes sharing one `sync/<room>.copy.json`; real fix = single owner per copy record, not done). Problems 2–4 not modelled. Quit/QuitTwice state counts grew vs the skill table (still pass).
   - Labels: risk:medium, area:sync, area:tests. Issue: Part of #2042.
2. `claude/project-thread-uh71ld-orgfix` (2 commits) — #2052 follow-ups:
   - `emailKey` (trim+lowercase) everywhere; re-invite of a person whose old membership WorkOS refused to end now takes it back (200 `rejoined`) instead of 409 / duplicate invitation.
   - Staff route `GET|POST /v1/admin/orgs/<id>/ending {membership, act: retry|clear}`, audited `org_ending`, op `hub_org_ending` (CLI/MCP). `kept_out` list so clear doesn't let the person back in.
   - Roster.tla extended (ClearForgets, SettleRowOnly fail as expected; Roster passes 3.4M states).
   - Gaps: not tried on real WorkOS; no Studio UI; `pnpm lint` last run before the final format fix (re-run).
   - Labels: risk:medium, area:hub (or area:org), area:tests. Issue: Closes follow-ups of #2052.
3. `claude/project-thread-uh71ld-stream` (4 commits) — large files a chunk at a time:
   - `fetchTo` (ops/chunk-fetch.ts) streams chunks to a temp file beside the destination, hashes incrementally, renames on success; `MediaMover.fetch(rel, f, into, …): 'fetched'|'here'`; `fetchBytes`/`openFile` removed; per-chunk `openPiece` for sealed files. Budget counts one chunk per file.
   - Large bench (3.4 GB, 1,509 files) recorded in bench/sync-open.json; one 224 MiB file: buffers 544→160 MB.
   - Gaps: killed fetch restarts the file; web memfs still holds the file until OPFS mirror; no real network.
   - Labels: risk:medium, area:sync, area:tests, no-visual-change. Issue: Part of #2049.

### Draft PR by the Mac session

- #2266 "gift org" (`hub_org_give`): approved by the person (rules OK). Needs CI green + independent review, then merge; then verify on UAT by gifting a test org.

### UAT retest (done 2026-12-20, Mac, UAT 31c4f723 → 0767fac5)

- #2042 Mac part all passed: rejoin via 重新连接 0.5 s; idle recovery ~4m11s/4m23s; edits made while apart land once in all four copies; removal shows `sync/access_ended`, files kept, unsynced files listed; status words correct for offline, closed and unanswered edits; undo over a peer's value is kept and explained.
- Small issue to fix: after removal an open Studio page may still show 已同步 for up to ~15 s (status polled every 15 s). Push the refusal to the page, or poll on socket close.
- Not covered: #2261/#2266-scale downloads on UAT, the >10 min offline "paused" state, BEAR-PC (Windows) two-member run, real Safari, 0.3 clients, #2047 24/72 h runs.
- Test org `uat2042-20261220` (`org_01MA7Q88WFJ1VBA8F2ZGQW53FN`, WorkOS Staging `environment_01M8WK50THXHTY42441JSMTM7T`, members test-studio owner + test-pro) is KEPT for the BEAR-PC run; deletion is approved by the person once that run is done.
- Full report on the Mac: `/Users/doodlebear/Documents/code/moga-uat2042-report.md`.
- #2266: risk label added, checks green, awaiting review.

## Approved decisions (person, 2026-12-20 05:08 UTC: "这 5 个都授权")

1. Production release of #2053 (#1601 `256238cdb`) and #2054 (#1629 `b92dcad1f`). Neither commit is on `main`. Follow docs/agents/pr-risk-labels.md high-risk release rules: separate candidates, Hub first then writers, isolated two-account checks, rollback command ready, evidence back on the issues. Announce start/end to the "UAT 素材市场" thread if UAT is touched.
2. `sync_state` stays in `agent/tools.json` approved (maintainer sign-off given by the person).
3. Delete test org `uat2042-20261220` after the retest.
4. #2266 gift-org rules accepted.
5. #2050: Hub seeing file paths and hashes in encrypted projects is accepted as the design trade-off.

## Gotchas

- Pre-push hook runs `pnpm check` (~20–25 min). Never `--no-verify`, never force-push. Build the engine first if engine changed: `cd engine && CARGO_TARGET_DIR=/tmp/axprobe/target cargo build --release --bin moga-gpu`, push with `MOGA_GPU=/tmp/axprobe/target/release/moga-gpu`.
- Run `node scripts/format-wasm.ts` after merges. Files over 800 lines fail the design lint (ops/live-copy.ts, core/sync-patch.ts, ops/cloud.ts, ops/live-sync.ts sit near the cap).
- New tests must be listed in `test/lists/*.txt`. Run single tests with `node --import ./test/home.ts --test <file>`.
- Merge: `gh api -X POST repos/HumanHarness/MOGA/pulls/N/ccr/ready_for_review`, wait `mergeable_state=clean`, `gh api -X PUT .../pulls/N/merge -f merge_method=squash -f sha=<head>`.
- PR bodies follow .github/pull_request_template.md; Studio changes need light/dark before/after via `pnpm evidence:publish --file <png> --source-sha <sha> --reviewed` (R2 upload is flaky; retry).
- AX updates: `node scripts/ax-issue.ts update <n> --thread "推进云同步交接任务" --note "..."` (scripts on the AX branch, worktree wt-2045 in the old container).
- The container's `MOGA_HUB_TOKEN` was a PRODUCTION token; never use it for tests. UAT test tokens are only on the Mac (`.env.test-accounts`); the Mac session acts only on the person's own words.
- Never open file-manager windows on the person's machines.

## sync_state in two sentences

`sync_state` is a read-only tool that lets an AI agent (built-in chat or an outside MCP client) ask "is this project synced, and if not, what is waiting and what should happen next", answering with one state word, relative file paths, an error code and the next step, but no device names, absolute paths or ids. It needed allowlisting because agent tools are opt-in and the project's rule asks a maintainer to approve each new one.
