# Which operations can reach another copy?

Run from the project root. The first command prints a Markdown inventory without starting the Studio or contacting the Hub.

```sh
node test/collaboration-operations.ts
node --test test/sync-coverage.test.ts
pnpm typecheck
```

The inventory partitions the [registry](../../ops/registry.ts) by primary effect. The first table gives sample files. One operation can write several paths, run other operations or do nothing for a particular input. The second table includes direct Hub writes and device controls. The third includes operations without a declared write, even when they reach the Hub or update presence. The separate `openWorld` list shows what MCP advertises. For example, `hub_sign_out` can end a session on the Hub without that hint.

A new operation needs exactly one entry in [the inventory](../../test/collaboration-operations.ts). The fast suite checks the names against the registry, the declared writers against the first two tables and the sample paths against live and snapshot scans. TypeScript checks the message and error tables against [both directions of the room protocol](../../core/sync-patch.ts). These checks cannot detect a new network call inside an existing operation.

## What can race?

TLC explores every ordering within each configuration's bounds. The models below describe effects shared by many operations. Run a model family with its checking script. For example, `node formal/sync/check.mjs` checks Room, Undo and Save. Some configurations deliberately disable a guard and must produce a counterexample.

| Concurrent actions                                                                                                                                                    | TLA+ modules under `formal/`                                                                              | Implementation checks under `test/`                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A person edits a file outside MOGA while another copy or a remote agent writes. A watcher misses an event, a socket drops before an acknowledgement, a copy restarts. | `sync/Room` abstracts one property. `agent/Agent` covers a remote MCP edit across machine restarts.       | `live-sync-order`, `live-sync-restart`, `live-unheard`, `monkey-sync`                           |
| Copies change attributes or keyframes, reuse ids or leave TSX temporarily invalid.                                                                                    | `tsx/Tsx`, `keys/Keyframes`                                                                               | `tsx-sync-monkey`, `keyframe-sync`                                                              |
| A copy calls `undo` or `redo` after another changes a subset of the fields, even back to their prior values.                                                          | `sync/Undo` interleaves delivered commits on independent fields. Room checks transport separately.        | `collaboration-monkey`, `live-undo`                                                             |
| Conversion races a private save or forced save while another device opens the latest snapshot.                                                                        | `sync/Save` checks client support at promotion. It abstracts files to feature requirements.               | `cloud`, `monkey-cloud`, `live-project-files` cover private saves and room upgrades separately. |
| A copy joins, seeds or resumes while the project is created, listed, moved or deleted.                                                                                | `project-link/ProjectLink`, `create/Create`, `lists/Lists`, `move/Move`, `delete/Delete`, `system/System` | `project-link`, `live-first-join`, `live-delete-tabs`                                           |
| An upload races quota changes, a sweep, or another device fetching bytes.                                                                                             | `media/MediaQuota`, `system/System`                                                                       | `live-sync-media`, `live-project-fonts`, `live-project-sources`                                 |
| Editors become viewers, a public link ends or participants leave.                                                                                                     | `access/Access`, `share/Share`, `presence/Remote`                                                         | `hub-plans`, `room-share`, `presence-cloud`                                                     |
| Feedback follows an element through removal, rename or undo.                                                                                                          | `feedback/Feedback` models placement only.                                                                | `feedback-place`                                                                                |

### Concurrent contributions and reversals

| Situation                                                                                  | TLA+ scope                                                                                       | Implementation check                                                    |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Two writers create the first replies or translations, or change tags.                      | `sync/Collections` keeps independent additions and checks delivery of the room's resolved patch. | `sync-collections`, `collaboration-races`                               |
| A peer edits a field after a reversal leaves the writer, including a change away and back. | `sync/Reversal` checks guarded and explicit patches together, with bounded history.              | `live-undo-delivery`, `collaboration-races`, `collaboration-schedule`   |
| A member leaves while another is editing.                                                  | `access/Membership` starts at the Hub's decision. It excludes messages already in flight.        | `hub-orgs` checks active and idle copies, rejoining and missed notices. |

Auto sync compares private saves. Live sync sends edits to a room. A passing delivery check alone says nothing about whether the Hub can promote an old private save. Check both paths. Branch contents, chat request delivery and cancellation, upload progress, encryption, sign-in and upstream membership events need separate implementation checks. No single model composes all of these events.

## Replay the random checks

```sh
COLLAB_SEEDS=20 COLLAB_STEPS=60 node --test test/collaboration-monkey.test.ts
COLLAB_SEED=7 COLLAB_STEPS=60 COLLAB_TRACE=1 node --test test/collaboration-monkey.test.ts
SEEDS=24 COPIES=4 PEOPLE=1 DROPS=1 node --test test/live-sync-order.test.ts
SEEDS=24 COPIES=4 STEPS=60 DROPS=1 node --test test/tsx-sync-monkey.test.ts
```

The first test runs `set_tsx_attrs`, `undo` and `redo` through the registry. It compares each copy against an independent record of edits and checks a new copy after the race. Save the failing seed, step count and trace. The seed reproduces the choices, while timing may vary. These walks use an in-memory room. They exercise a sample of the inventory and make no claim about deployed accounts or physical devices.

### Replay delivery independently of editing

```sh
node --import ./test/home.ts --test test/collaboration-races.test.ts test/live-undo-delivery.test.ts
SCHEDULE_SEEDS=30 node --import ./test/home.ts --test test/collaboration-schedule.test.ts
SCHEDULE_SEED=3 SCHEDULE_TRACE=1 node --import ./test/home.ts --test test/collaboration-schedule.test.ts
```

The fixed cases try both room orders from the same revision. The seeded cases control when writes reach the room and when each copy receives its ordered answers. They repeat sends, interrupt acknowledgements, restart the in-memory room and both clients, and join from an empty directory. Check what each author contributed and how often each change landed before comparing copies. Save the seed, case and trace on failure.

The collection model treats order as immaterial. The reversal model starts with one prepared reversal and checks the room's choice of fields. Real history, transport retries and on-disk contents are checked separately by the implementation tests. Neither model covers deployed identities or physical device failures.
