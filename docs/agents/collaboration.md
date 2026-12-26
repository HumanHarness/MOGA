# Which operations can reach another copy?

Run from the project root. The first command prints a Markdown inventory without starting the Studio or contacting the Hub.

```sh
node test/collaboration-operations.ts
node --test test/sync-coverage.test.ts
pnpm typecheck
```

The inventory partitions the [registry](../../ops/registry.ts) by primary effect. The first table gives sample files. One operation can write several paths, run other operations or do nothing for a particular input. The second table includes direct Hub writes and device controls. The third includes operations without a declared write, even when they reach the Hub or update presence. The separate `openWorld` list shows what MCP advertises. For example, `hub_sign_out` can end a session on the Hub without that hint.

A new operation needs exactly one entry in [the inventory](../../test/collaboration-operations.ts). The fast suite checks the names against the registry, the declared writers against the first two tables and the sample paths against live and snapshot scans. TypeScript checks the message and error tables against [both directions of the room protocol](../../core/sync-patch.ts). These checks cannot detect a new network call inside an existing operation.

## Review a feature

Start with the person's task and the operation an agent will call. Add its storage decision to the [inventory](../../test/collaboration-operations.ts) and select the matching behavior in [feature-contracts.ts](../../test/feature-contracts.ts). The same operation must appear once in each list. The contract groups operations by how they interact, independently of which files they touch. For a change to an existing operation, revisit the contract even when its name stays the same.

1. **Agent access.** Give creative operations to both the in-app agent and the outside MCP client. Try the actual call, including the discovery path when a tool is loaded on demand. A replacement operation may provide the route. Reserve sign-in, consent and personal judgments for the person. Explain a restricted surface in the PR. Do not extend the list of pre-existing operations outside shared workflows to avoid making a decision.
2. **Human interaction.** Link the feature map journey. Exercise the action from the Studio or its conversation, then inspect the result, the explanation of an error and the route back. A dedicated control is useful only when a person needs one. For a visual change, attach the comparisons the PR template asks for. For a change without a visible control, show the person's request and the observable result.
3. **Verification.** Select a positive TLA+ module registered with its TLC runner and a seeded test registered with the fast suite. Reuse a model only when its state and actions cover the proposed behavior. For a new race, demonstrate that removing the protection breaks an invariant or test. Record the model bounds, real operations run, seed and device coverage in the PR.

### Seven decisions for a shared operation

| Question                                  | Record                                                            |
| ----------------------------------------- | ----------------------------------------------------------------- |
| What must survive two simultaneous edits? | `keep`, including which identities distinguish the edits          |
| What may replace an earlier result?       | `overwrite`, including the ordering rule                          |
| Can the same request be delivered twice?  | `retry`, distinguishing delivery from executing the command again |
| What can a disconnected copy do?          | `offline`, including the point at which to check the base again   |
| What changes when access is withdrawn?    | `permission`, including queued work                               |
| Whose edit may be reversed?               | `undo`, including operations outside project history              |
| How can the person recover?               | `recovery`, including where local edits remain                    |

For example, a reply has its own id. Retrying its delivery should keep one copy. A second person replying with the same words should create a second reply. A test that checks only that both screens match can miss the loss of both replies.

`pnpm lint` checks the registry against these decisions, the in-app toolset, both MCP catalogs including deferred schemas, the journey and the test registrations. It cannot judge usability or infer that a model matches the implementation. Run the actual checks separately. The PR's CI uses paths such as `formal/sync/Room` in the contract file to select TLC families. When no model or journey fits, add one.

## What can race?

TLC explores every ordering within each configuration's bounds. The models below describe effects shared by many operations. Run a model family with its checking script. For example, `node formal/sync/check.mjs` checks Room, Undo and Save. Some configurations deliberately disable a guard and must produce a counterexample.

| Concurrent actions                                                                                                                                                    | TLA+ modules under `formal/`                                                                              | Implementation checks under `test/`                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A person edits a file outside MOGA while another copy or a remote agent writes. A watcher misses an event, a socket drops before an acknowledgement, a copy restarts. | `sync/Room` abstracts one property. `agent/Agent` covers a remote MCP edit across machine restarts.       | `live-sync-order`, `live-sync-restart`, `live-unheard`, `tsx-sync-monkey`                       |
| Copies change attributes or keyframes, reuse ids or leave TSX temporarily invalid.                                                                                    | `tsx/Tsx`, `keys/Keyframes`                                                                               | `tsx-sync-monkey`, `keyframe-sync`                                                              |
| A copy calls `undo` or `redo` after another changes a subset of the fields, even back to their prior values.                                                          | `sync/Undo` interleaves delivered commits on independent fields. Room checks transport separately.        | `collaboration-monkey`, `live-undo`                                                             |
| Conversion races a private save or forced save while another device opens the latest snapshot.                                                                        | `sync/Save` checks client support at promotion. It abstracts files to feature requirements.               | `cloud`, `monkey-cloud`, `live-project-files` cover private saves and room upgrades separately. |
| A copy joins, seeds or resumes while the project is created, listed, moved or deleted.                                                                                | `project-link/ProjectLink`, `create/Create`, `lists/Lists`, `move/Move`, `delete/Delete`, `system/System` | `project-link`, `live-first-join`, `live-delete-tabs`                                           |
| An upload races quota changes, a sweep, or another device fetching bytes.                                                                                             | `media/MediaQuota`, `system/System`                                                                       | `live-sync-media`, `live-project-fonts`, `live-project-sources`                                 |
| Editors become viewers, a public link ends or participants leave.                                                                                                     | `access/Access`, `share/Share`, `presence/Remote`                                                         | `hub-plans`, `room-share`, `presence-cloud`                                                     |
| An extension's write waits for the project while the person disables, updates or enables it again.                                                                    | `extension/Grant`: one project, one call, two enablings.                                                  | `extension-access`                                                                              |
| A gesture in an extension's panel races another edit of the file, a save of the panel's code or the end of its access.                                                | `extension/Panel`: one panel, one file, three versions of the code.                                       | `extension-panel`, `extension-panel-schedule`                                                   |
| Feedback follows an element through removal, rename or undo.                                                                                                          | `feedback/Feedback` models placement only.                                                                | `feedback-place`                                                                                |
| A built-in chat turn writes compositions with its own tools and pins them in a comparison.                                                                            | `agent/TurnPin` settles the turn's files once before the pin.                                             | `collaboration-agent`                                                                           |
| A chat ask's home crashes or is cut off mid-turn, the sender sees it offline, or the asker loses membership or edit access between take and tool.                     | `agent/Takeover` leases each ask with an epoch, fences stale results and rechecks access before the tool. | `live-agent-handoff`, `live-agent-monkey`, `room-inflight`                                      |
| A gesture on the preview's frame is held while a tab switches, Escape is pressed, a late answer comes or an outside write moves a cut.                                | `frame-gesture/FrameGesture`                                                                              | `frame-gesture`                                                                                 |

### Concurrent contributions and reversals

| Situation                                                                                         | TLA+ scope                                                                                       | Implementation check                                                        |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Two writers create the first replies, translations, library folders or media ids, or change tags. | `sync/Collections` keeps independent additions and checks delivery of the room's resolved patch. | `sync-collections`, `library-sync`, `library-monkey`, `collaboration-races` |
| A peer edits a field after a reversal leaves the writer, including a change away and back.        | `sync/Reversal` checks guarded and explicit patches together, with bounded history.              | `live-undo-delivery`, `collaboration-races`, `collaboration-schedule`       |
| A member leaves while another is editing.                                                         | `access/Membership` starts at the Hub's decision. It excludes messages already in flight.        | `hub-orgs` checks active and idle copies, rejoining and missed notices.     |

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

### Replay many copies over a weak network

```sh
node --import ./test/home.ts --test test/live-sync-weak.test.ts
WEAK_SEED=4 WEAK_COPIES=10 WEAK_STEPS=40 WEAK_ROUNDS=2 WEAK_KEEP=8 node --import ./test/home.ts --test test/live-sync-weak.test.ts
WEAK_SCALE=20,50 WEAK_SEEDS=6 node --import ./test/home.ts --test test/live-sync-weak-scale.test.ts
WEAK_SCALE=10 WEAK_MINUTES=1440 node --import ./test/home.ts --test --test-timeout=0 test/live-sync-weak-scale.test.ts
WEAK_CLOCK=1 WEAK_SCALE=10 WEAK_ROUNDS=600 WEAK_SEED=2047 node --import ./test/home.ts --test --test-timeout=0 test/live-sync-weak-scale.test.ts
```

The fast file runs ten copies, five per account, through two rounds. The manual file runs 20 and 50 copies, or a session that keeps adding rounds for `WEAK_MINUTES` of real time. `WEAK_CLOCK=1` moves the clock instead of waiting, so a session runs about five times faster and its seed replays exactly. [The network](../../test/live-weak.ts) keeps each socket in order and delays every message on its own, so copies hear the room in different orders. It duplicates changes, cuts links with some of what they carried still arriving, cuts a link right after the room has a change so its answer is lost, holds a copy offline for a few steps or a whole round, and restarts the room once a round. At every step a copy that says it is synced (live, nothing `pending` or `unconfirmed`) must have its last edit in the room. `WEAK_KEEP=8` makes a long-offline copy rejoin from the whole state instead of a catch-up. After each round the network calms. [The session](../../test/live-weak-session.ts) then checks that every copy has the room's files and that the room applied each change once. Layers a copy added and kept must still exist, and layers it removed must stay gone. Each copy's own keyframe value on a shared element must match its last edit. Finally a cold copy joins and must get the same project. Each run prints its answer times, recovery after calm, peak backlog and peak memory. A failure prints its `WEAK_SEED=…` replay line and the last events. Everything runs in one process against an in-memory room and never reaches a deployed Hub.

### Replay a collaboration failure

Tests using [schedules](../../test/collaboration-seeds.ts) print the seed in each test name. Run the failing file alone with that seed. For more schedules unset `SCHEDULE_SEED` and set `SCHEDULE_SEEDS` to the number of runs. The seed controls generated choices, not the OS scheduler or the browser.

```sh
SCHEDULE_SEED=3 node --import ./test/home.ts --test test/collaboration-keyframes.test.ts
SCHEDULE_SEEDS=12 node --import ./test/home.ts --test --test-concurrency=1 test/live-agent-monkey.test.ts test/room-inflight.test.ts
```

For recovery across tabs, run the browser cases in `test/web-tabs.test.ts` as well as `test/live-read.test.ts`. For a multi-file reversal, run `test/collaboration-batch.test.ts` on a desktop. The child exits between file writes. This covers process termination with the same device storage available on restart. It cannot establish durability after a power failure. For one operation stopped by a kill, a full disk or a failing disk at each write, run `test/crash-recovery.test.ts`, and `formal/sync/CrashWrite.tla` through `node formal/sync/check.mjs`. It checks that every write a commit names is flushed before the commit, not a real power cut.
