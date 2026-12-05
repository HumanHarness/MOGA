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

| Config | Models | Expected today |
| --- | --- | --- |
| `OpfsMirror.cfg` | the code as it is | broken |
| `Guarded.cfg` | operations refuse to write in a project whose `moga.json` is gone | still broken (see bug 2) |
| `BootRepairs.cfg` | boot writes `moga.json` again when the folder has files but none | `AlwaysStarts` holds |
| `Fixed.cfg` | `Guarded`, plus the mirror removes a gone folder before any path inside it | both rules hold |

## What it found

1. **A deleted starter project comes back without `moga.json`.** It breaks `AlwaysStarts`, and it reproduces on the real build. The steps:
   1. Delete the starter from another project.
   2. The folder is removed from OPFS.
   3. `moga.ts` keeps the starter's context (`onClosed` skips `dir === PROJECT`), so an operation through the tab's default `/api/ops` still writes into it. For example, `new_chat` writes `chats/<id>.json`, and the history's `commits.jsonl` is written too.
   4. The mirror writes those files to OPFS.
   5. The next start fails.

   Replay it with `node formal/opfs/replay.mjs` (needs `pnpm web:build`; `CHROMIUM=<path>` picks the browser). It exits 1 while the bug is there.
2. **The mirror can remove `moga.json` before the folder.** It breaks `NoFolderWithoutJson`, and the evidence is the model plus reading the code; it was not reproduced live. `flushOnce` mirrors the touched paths in the order they were touched, with one `await` each. When `moga.json` was rewritten and the project was then deleted before the next mirror, `moga.json` is removed first. A tab that ends before the folder's own removal leaves the other files without `moga.json`.

## Reading a result

- `DIFF` on `OpfsMirror` or `Guarded` that reads `pass`: a code change may have fixed a bug. Check that the model now describes the fix in the code, then update `EXPECT` and the table above.
- `DIFF` on `BootRepairs` or `Fixed`: either the change broke the promise, or the model no longer matches the code. TLC prints the shortest path. Read it with the pstack `/statechart` skill, and tell each step in the code's words. Before you call it a bug, replay the path on the real build the way `replay.mjs` does. If it does not reproduce, assume the model is wrong until you show otherwise: fix the model, never the rule.
- When a change to the covered code is intended, update the action it changes in `OpfsMirror.tla`. Keep each action one indivisible step in the code, and keep the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Boot` | `web/src/store.ts` `boot()`, `seed()`; `web/src/moga.ts` `start()` |
| `WriteOther`, `WriteJson` | operations writing through memfs, `web/src/node/fs.ts` (`touched`) |
| `Delete` | `ops/projects.ts` `deleteProject` (`fs.rmSync` recursive) |
| `MirrorFile`, `MirrorDir` | `web/src/store.ts` `flushOnce()`, `writeOpfs()`, `removeOpfs()`, `listFiles()` |
| `End` | the tab closed, reloaded or killed: memory and `touched` lost |

Assumed and not modeled:
- One file written to OPFS is whole, old or new. `createWritable` puts its swap file in place on close, and `opfs-writer.ts` moves a whole temporary file in.
- `removeEntry(…, { recursive: true })` removes a folder whole or not at all.
- Projects other than the starter, and the lazy read of a project's files (`ensureProject`), which reads the same files that boot would.
- A storage-full write failure (`failed`, `TRIES`).

Sync commit: `894f7cd8c5bb5f5fec11d923d7583d72e5f95884`. The model describes the code above at that commit. Move this commit forward only after you have confirmed that the model still describes the code at the new commit.
