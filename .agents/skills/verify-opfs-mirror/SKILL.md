---
name: verify-opfs-mirror
description: Model-check that the web tab always starts again after its project is mirrored to browser storage (OPFS), deleted, or cut off mid-mirror. Use when a change touches web/src/store.ts (boot, seed, flush, writeOpfs, removeOpfs), web/src/opfs-writer.ts, web/src/node/fs.ts (touched), web/src/moga.ts (start, contexts, onClosed), or deleteProject in ops/projects.ts, or when the web tab fails to start with "ENOENT … moga.json".
---

# Verify the OPFS mirror

The web tab keeps its starter project (`/moga/project`) in memory and mirrors it to the browser's storage (OPFS). On the next start, `store.ts boot()` seeds a project only when OPFS holds none of its files. Otherwise `moga.ts start()` opens the project and reads its `moga.json`. **Property: the tab always starts again.** A project folder in OPFS that has files but no `moga.json` breaks it, and every later start then fails with `ENOENT: no such file or directory, open '/moga/project/moga.json'`. A person on an iPad has no way out of that.

`formal/opfs/OpfsMirror.tla` models the code. TLC checks every order of these steps, with the tab ending between any two of them:
- writing in memory;
- deleting the project;
- mirroring one touched path;
- the tab ending, then starting again.

## Run

```
node formal/opfs/check.mjs        # or: pnpm verify:opfs
```

It needs `java`. It uses `TLA2TOOLS=<tla2tools.jar>` when set. Otherwise it downloads TLC 1.7.4 once to `~/.cache/moga-tla` and checks the file's sha256. It runs in under 10 seconds.

Each config should give the result listed for it in `EXPECT` in `check.mjs`. Each line prints `ok` or `DIFF`. The script exits 0 when every config gives its expected result, 1 when one differs, and 2 when TLC did not run.

| Config | Models | Expected |
| --- | --- | --- |
| `OpfsMirror.cfg` | the code: an operation refuses a deleted project (`web/src/moga.ts` `registry.runOp`), the mirror removes what is gone first, a folder before what was in it (`store.ts` `flushOnce`), and boot gives the start project its `moga.json` again (`store.ts` `boot`) | both rules hold |
| `Before.cfg` | the code before those three (894f7cd) | broken: the check can fail |
| `NoRepair.cfg` | the two fixes at the source, without the boot repair | both rules hold |
| `GuardOnly.cfg` | refusing a deleted project alone | `NoFolderWithoutJson` broken (bug 2) |
| `RepairOnly.cfg` | the boot repair alone | `AlwaysStarts` holds |
| `MadeHeld.cfg` | an export goes on in a project deleted meanwhile (`made-in-storage.ts` without `stopIn`) | `StaysDeleted` or `NoFolderWithoutJson` broken |
| `MadeBetween.cfg` | the same, deleted between two files of the export, when none of them is open (`whileThere` in `made-in-storage.ts` left out) | `StaysDeleted` or `NoFolderWithoutJson` broken |
| `MadeAgain.cfg` | a folder deleted and made again before the mirror runs, without `web/src/went-before.ts` | `SameAsMemory` broken |

`SameAsMemory`: once the mirror has caught up, storage holds the project's files memory holds and no others, so the next start brings nothing back.

## What it found (both fixed)

1. **A deleted start project came back without `moga.json`.** The start project was deleted from another project, and its folder left OPFS. `moga.ts` keeps the start project's context (`onClosed` skips `dir === PROJECT`), so an operation through the tab's default `/api/ops` still wrote into it. `new_chat` wrote `chats/<id>.json`, and the history wrote `commits.jsonl`. The mirror stored those files, and every later start failed. It was replayed on the real build. Now `registry.runOp` in `web/src/moga.ts` refuses every operation that runs in a project whose `moga.json` is gone, except the home operations. `test/web-boot.test.ts` (*the start project deleted from another project stays deleted*) covers it, and `node formal/opfs/replay.mjs` replays it step by step: it exits 0 with the fix and 1 with the bug (needs `pnpm web:build`; `CHROMIUM=<path>` picks the browser).
2. **The mirror could remove `moga.json` before its folder.** This comes from the model and the code; it was not reproduced live. `flushOnce` used to mirror the touched paths in the order they were touched, with one `await` each. If `moga.json` was rewritten and the project was then deleted, `moga.json` went first, and a tab that ended in between left the other files without it. Now `flushOnce` handles what is gone before what is written, and a shorter path first.

## Reading a result

- `DIFF` on `OpfsMirror`, `NoRepair` or `RepairOnly`: either the change broke the promise, or the model no longer matches the code.
- `DIFF` on `Before` or `GuardOnly` that reads `pass`: the model changed so that it can no longer find the bugs. Undo that change: these configs are what show the check can fail. TLC prints the shortest path. Read it with the pstack `/statechart` skill, and tell each step in the code's words. Before you call it a bug, replay the path on the real build the way `replay.mjs` does. If it does not reproduce, assume the model is wrong until you show otherwise: fix the model, never the rule.
- When a change to the covered code is intended, update the action it changes in `OpfsMirror.tla`. Keep each action one indivisible step in the code, and keep the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Boot` | `web/src/store.ts` `boot()`, `seed()`; `web/src/moga.ts` `start()` |
| `WriteOther`, `WriteJson` | operations writing through memfs, `web/src/node/fs.ts` (`touched`) |
| `Delete` | `ops/projects.ts` `deleteProject` (`fs.rmSync` recursive) |
| `MakeAgain`, `went`, `TakesOld` | `fs.ts` `wentAway`; `web/src/went-before.ts`, `web/src/opfs-dir.ts` `staleIn()`: what storage has left of a folder that went and is there again |
| `MirrorFile`, `MirrorDir` | `web/src/store.ts` `mirrorPaths()` (its order: `DirFirst`), `writeOpfs()`, `removeOpfs()`, `listFiles()` |
| `MakeFilm`, `FilmMade`, `StopMade` | `web/src/made-in-storage.ts` `makeInStorage()` (`moveIn`), `stopIn()`: a film written straight to storage as it is encoded |
| `GuardGone` | `web/src/moga.ts` `registry.runOp` |
| `End` | the tab closed, reloaded or killed: memory and `touched` lost |

Assumed and not modeled:
- One file written to OPFS is whole, old or new. `createWritable` puts its swap file in place on close, and `opfs-writer.ts` moves a whole temporary file in.
- `removeEntry(…, { recursive: true })` removes a folder whole or not at all.
- The model only requires a gone folder to be removed before the paths in it. The code also removes every gone path before it writes, which is a stricter order.
- An export starts in a project whose `moga.json` is in storage: the operation that made the project answered after that.
- Projects other than the starter. Lazy reads are checked separately below.
- Storage exhaustion is checked separately by `formal/opfs/TabRecovery.tla` and `formal/opfs/StorageLoss.tla` in the same runner.

## Deletion while opening a project

The original 24 configs do not split a lazy read at the await in `store.ts take`. `LazyRead.tla` checks a file read racing a local deletion of that file or its folder. With Web Locks, `ensureProject` holds the mirror lock from enumeration through installation, and `pendingChange` checks ancestors too. `LazyRead.cfg` passes. `LazyBefore` (d86875f65), `LazyFileOnly` (only the file checked), and `LazyUnlocked` (a mirror can claim the deletion during the read) must violate `DeletedStaysGone`. This model assumes successful removal and one snapshot. It does not check lock progress, peer deliveries, retries or a browser without Web Locks.

`test/web-tabs.test.ts` runs the mirror directly in blank tabs when built with its test entry. Replay the two sequences with seeds 7814 and 9917 in `web/test/mirror-exercise.ts`. They use distinct paths in one project. The deterministic cases inject a recursive deletion during a read, a refused removal, interrupted startup files and a merge queued behind an operation through a full retry budget.

## Web edit acknowledgement

Run `node formal/opfs/ack-research.mjs` with Node 26. See `formal/opfs/ack-research.md` for the module fixtures and the forced-close browser replay. `Acknowledgement.tla` checks two successive edits, each with a composition and history. Every confirmed generation must be present or superseded in both files at any possible close. `EarlyReply` and `SilentWriter` must violate `Durable`. This assumes whole-file writes and a single tab. It does not prove lock progress, merge semantics or recovery from a close before acknowledgement.

## Full or emptied storage

`StorageLoss.tla` models one tab whose storage may be full at the first start, refuse a write, or be emptied under the
tab, and the tab closing at any point. `StorageLoss.cfg` is the code (`web/src/local-copy.ts`, `web/src/leave-guard.ts`,
`store.ts` boot and mirror): the tab always starts, a refused write is said (`SaysUnsaved`), what is not in storage is
in memory and tried again (`Recoverable`), and no close loses a change silently (`NoSilentLoss`: the page asked first, or
storage holds nothing and the next start says what went); with the mirror and the idle tab's look every 5 s (`Look`,
`LOOK_EVERY`) fair, storage emptied under the open tab is written back even when it writes nothing (`WrittenBack`).
`StorageSilent`, `StorageNoStart`, `StorageEvict` and `StorageQuiet` are the code before (ec45ce24c) and must each
fail; `StorageIdle` (no look while idle, abce463bb) must fail `WrittenBack`. In `StorageTabs.tla`, `Looks` lets a tab
with nothing to write mirror when it would find storage stale. `StorageTabs.tla` models two open tabs when storage
is emptied, one holding a project the other never read, and a third tab that may start afresh on the emptied storage:
`StorageTabs.cfg` is the code (`web/src/storage-loss.ts`: a generation in the mirror's own file, told to the other
tabs, and a new one written over a fresh start) and passes, no close losing a change silently and no edit made since
storage was emptied overwritten (`NoOverwrite`); `StorageTabsExists` (the file being there is the whole check,
5fa96686c), `StorageTabsUntold` (no tell) and `StorageTabsAdopt` (a write-back over a fresh start keeps its start
generation) must fail. `StorageTabsFull` starts both tabs with no generation (storage full): the first written once
storage has room is a `first:` one, which the other tab takes, and passes; `StorageTabsFullRestart` (taking it for a
fresh start, b140cb82f) must fail `NoOverwrite`. `StorageTabsFullFresh` (storage then emptied and started afresh by a
third tab, whose `start:` generation a tab with none writes its memory over) passes; `StorageTabsFullStart` (the first
generation a `start:` one too, so every one is taken, 6aa2bcb54) must fail `NoSilentLoss`. `test/web-local-copy.test.ts` checks the pieces
against a fake OPFS with a quota; `test/web-storage-full.test.ts` the real tab in Chromium.

## A file another tab reads

`LetGo.tla` models one tab replacing a large file another reads through a handle (`web/src/let-go.ts`,
`web/src/shared-files.ts`), the first closing at any point and the second sometimes too slow to answer. `LetGo.cfg` is
the code: the new file gets stored, and the second tab always has the stored one open again in the end. `LetGoUnasked`
(the first only tries again), `LetGoSkipped`
(the second leaves the file while it has a change of its folder to mirror), `LetGoTold` (the second takes the file up only when told of a new one) and `LetGoAtOnce`
(without waiting for the storage lock) must each fail. It assumes one holder and that a move or removal is whole.

## Two idle tabs

`TabNews.tla`: what one tab tells the other ends. Taking a file stamps the project in the tab that takes it, so a tab must
not take the other's stamp (`web/src/tabs.ts` `ownOnly`); `TabNewsStamp` does and must fail `Quiet`.

`TabReceipt.tla`: an edit made while another tab's files come in is confirmed. Those are in storage already, so they are not
what the edit waits for (`web/src/mirror-progress.ts` `taken`); `TabReceiptTaken` counts them and must fail `Confirmed`.

`RefusedWrite.tla`: a write storage refuses, or a tab ending in it, leaves nothing the next try takes for another tab's
(`web/src/opfs-dir.ts` `writeFile`, `web/src/store.ts` `readOpfs`). `RefusedLeft` leaves the empty file made before the
write, and `RefusedEnds` still reads an empty JSON file; both must fail `Whole`.

## A full disk and an account change

`TabRecovery.cfg` models one open copy, two edits of a file, a second tab changing sign-in and the room changing edit access. Pending writes must be retriable, a session must belong to one account, and only the editor may send. `DropFull`, `MergeAccount`, `ReuseSocket` and `IgnoreReader` must each find a counterexample. Check the actual browser paths with `test/web-tabs.test.ts` and replay role changes with `test/live-read.test.ts`. The model starts enforcing the new identity at session delivery. Closing a tab can still lose bytes OPFS refused.

Sync commit: the commit that last changed this line (`git log -1 --format=%H -S"Sync commit" -- .agents/skills/verify-opfs-mirror/SKILL.md`). The model describes the code above at that commit. Move this commit forward only after you have confirmed that the model still describes the code at the new commit.
