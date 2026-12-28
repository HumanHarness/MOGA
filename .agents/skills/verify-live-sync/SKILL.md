---
name: verify-live-sync
description: Model-check and stress-test that every copy of a live-synced project ends with the same project as its room, whatever order edits, answers and dropped sockets come in, and that keyframes edited on several devices at once are never lost. Use when a change touches hub/room.ts (RoomCore.receive, Room.webSocketMessage, join, legacyChanges), ops/live-copy.ts (flush, receive, applyRemote) or ops/live-keep.ts (who a copy is across a restart), core/sync-patch.ts (diff, apply, `@<prop>`), how keyframes are written (set_param, edit_elements keyframes, the Studio's keyframe popover) or ops/history.ts apply, or when two devices, people or agents end with different projects or lose keyframes.
---

# Verify live sync

Every copy of a project (a browser tab, the desktop app, a local agent, another person in the same organization) sends what it changed to the project's room on the Hub. The room applies each change, numbers it with the next revision and sends it to every copy; each copy applies what the room sent on the room's files as it last heard them (its shadow) and keeps what it changed meanwhile on top. **Property: when nothing is on its way and no copy has anything left to send, every copy has the room's project.** A break leaves two people looking at different projects with nothing to tell them, and the next new copy gets a third.

Two checks, one per layer:

```
pnpm verify:sync                                  # TLA+: formal/sync/Room.tla, every order in a small model (about two minutes)
SEEDS=200 COPIES=4 DROPS=1 node --test test/live-sync-order.test.ts   # the real code, random orders (pnpm test runs 12 seeds)
WEAK_SCALE=20,50 node --import ./test/home.ts --test test/live-sync-weak-scale.test.ts  # 10/20/50 copies, weak network (fast list: 10)
```

`verify:sync` needs `java`; it uses `TLA2TOOLS=<tla2tools.jar>` when set, else downloads TLC 1.7.4 once to `~/.cache/moga-tla` (formal/tlc.mjs checks its sha256). Each config prints `ok` or `DIFF`; exit 0 when every config gives the result in `EXPECT` in `formal/sync/check.mjs`.

| Config | Models | Expected |
| --- | --- | --- |
| `Room.cfg` | the code: three copies, three edits, one dropped socket (what it carried may still arrive) and its hello, answered by `state` or `catchup`; copy ids and numbers; the room answers one message at a time | `Agree`, `Kept`, `Once`, `Knows` hold (about 1.04M states, about 1.5 min) |
| `Before.cfg` | the room before it answered one at a time: a change with media took its revision only after awaiting `bytes()` | `Agree` broken |
| `Reconnect.cfg` | the copy before it had an id (`Ids = FALSE`): named by its socket, a change on its way forgotten on hello | `Once` broken (`Kept` too, when checked alone) |
| `Quit.cfg`, `QuitTwice.cfg` | a copy's process ends at any moment and starts again from what it kept: its id, last number and the change on its way (`Keeps = TRUE`, `ops/live-keep.ts`), and what it agreed with the room, maybe some revisions older | every rule holds (about 1.7M and 1.3M states) |
| `Forget.cfg` | the copy before it kept who it is (`Keeps = FALSE`): a new id each start, the old id never fenced | `Once` broken |
| `DeafFull.cfg`, `DeafQuit.cfg`, `DeafFail.cfg` | the folder's watcher may drop any of an edit's events (`Deaf = TRUE`: a Mac's FSEvents in a burst, an edit outside MOGA); the copy looks at its files' stamps before it sends, every `LOOK_MS` and before it measures what the room sent against what changed here (`Rescan = "full"`, `ops/live-stamps.ts`); with a quit, and with the room failing | every rule holds, and `Converge` (liveness, `FairSpec`): every edit reaches every copy (about 1.3M, 62K and 204K states) |
| `Deaf.cfg` | the copy before it looked at stamps (`Rescan = "none"`): it sent only what the watcher reported | `Kept` broken: the room's next change to the file is written over the edit |
| `Twin.cfg` | the room's fence for a copy's id passes its own numbers (`Twins = TRUE`: another process as the same copy, a kept record behind); the room answers a change at or below it (`ignored`) and a hello's answer says it (`fence`), so the copy numbers past it at once (`AnswerStale = TRUE`) | every rule holds, and `NoWait`: no copy waits on an answer only the watchdog ends |
| `TwinSilent.cfg` | the room before #2042: a change at or below the fence answered nothing | `NoWait` broken: the copy waits `ANSWER_MS` (a minute; 68 s on UAT) |
| `DeafSend.cfg`, `DeafLate.cfg` | stamps looked at only before a send (`Rescan = "send"`, #1058 at first) | `Kept` broken as above; with `Kept` left out, `Converge` broken: an edit whose every event was dropped is never sent |

**A copy away for long** (`formal/sync/LongAway.tla`, run by the same command, alone with `node formal/sync/check.mjs LongAway`; `test/live-sync-long-offline.test.ts`; random, over days to months: `test/long-away-monkey.test.ts`, more with `AWAY_SEEDS`, `AWAY_STEPS`, `AWAY_FROM`): its link paused after ten minutes offline and started again, or its process ended, while the room's log and its record of the copy (30 days) let go. **`NoSilentLoss`**: once quiet, the copy's last edit landed or is kept aside (`.moga/dropped/<rev>/`); **`NoReplay`**: a landed edit is never applied again over a later value.

| Config | Models | Expected |
| --- | --- | --- |
| `LongAway.cfg` | the code: a paused link measures every file on starting again; a room that forgot the copy says `forgot`, and says it again to a hello whose answer was lost, and the copy keeps its unsure change aside | both hold |
| `LongAwayPause.cfg` | a paused link took its stamps again on starting | `NoSilentLoss` broken |
| `LongAwayForgot.cfg` | the room answered 0 applied for a copy it forgot | `NoReplay` broken |
| `LongAwayLost.cfg` | the answer to a forgotten copy's hello lost (`LostAnswer`), and the room kept 0 applied after it (`KeepAnswer = FALSE`) | `NoReplay` broken: the second hello heard nothing landed |
| `LongAwayGuess.cfg` | the change sent again when the room's value is still the one the copy agreed | `NoReplay` broken: another write set it back |
| `LongAwayGone.cfg` | the change on its way was made to an element deleted meanwhile, and neither the room nor a forgotten copy said it had no place (`SaysGone = FALSE`) | `NoSilentLoss` broken |
| `LongAwayWitness.cfg` | the code | `NoAside` broken: the kept-aside path is reached |

**What a copy says of its changes** (`formal/sync/Status.tla`, alone with `node formal/sync/check.mjs Status`; `test/live-sync-order.test.ts`, the unconfirmed test): the word the rail and `sync_state` give from the copy's `pending` and `unconfirmed` (`ops/live-report.ts`). **`Honest`**: it says synced only when the room has the copy's value and the copy heard so, across drops that lose answers and the change on the wire, a restart (memory lost, files measured again; `test/live-sync-restart.test.ts`), and an edit between a change's read and its send (`test/live-edit-again.test.ts`).

| Config | Models | Expected |
| --- | --- | --- |
| `Status.cfg` | the code: unconfirmed and pending said before synced | `Honest` holds |
| `StatusBefore.cfg` | the rail before: synced whenever the link was live with no media moving | `Honest` broken: an edit not yet sent |
| `StatusRestartBefore.cfg` | the copy before: after a restart nothing measured counted as written | `Honest` broken: an edit made before the restart, joined, said synced |
| `StatusReadBefore.cfg` | the copy before: a send cleared every write seen up to it, though it carried only what it read (the change is read under the lock, then kept and its media uploaded) | `Honest` broken: edit, read, edit, send, the first answered, said synced |

**A member let go, then added back** (`formal/sync/Rejoin.tla`, alone with `node formal/sync/check.mjs Rejoin`; `test/live-rejoin.test.ts`): the room turns copy B away for access (`ACCESS_ENDED`, its link to error) while another member writes, B edits meanwhile, and B is added back. **`Rejoins`** (liveness, `FairSpec`): once B is a member for good, its link is not turned away for good (`LiveSync.rejoin`: the backoff in `ops/live-rejoin.ts`, or `live_sync_reconnect`). **`NoReplay`** and **`NoSilentLoss`** as in `LongAway`: the change on its way when B was turned away lands once and never over a later edit, and B's last edit lands.

| Config | Models | Expected |
| --- | --- | --- |
| `Rejoin.cfg` | the code: a refused copy says hello again; its error state keeps the change on its way unsure (`ops/live-link.ts` `refusedOf`) | every rule holds |
| `RejoinBefore.cfg` | nothing moved the link out of error (only a restart reconnected) | `Rejoins` broken |
| `RejoinForget.cfg` | the refusal forgot the change on its way and marked its files changed here | `NoReplay` broken: sent again over the other member's later edit |
| `RejoinWitness.cfg` | the code | `NoUnsureRefused` broken: B is turned away holding a change the room had applied |

**Another program writes while a copy takes the room's change** (`formal/sync/Late.tla`, alone with `node formal/sync/check.mjs Late`; `test/live-late.test.ts`): `Room.tla` takes `Hear` as one step, but a program that takes no lock of ours may write between the copy's look, read, write and commit. **`Kept`**: its write is never written over; **`Noticed`**: the copy knows of it or its next look finds it; **`Lands`** (liveness): it reaches the room.

| Config | Models | Expected |
| --- | --- | --- |
| `Late.cfg` | the code: each file's stamp asked for again right before it is written (`ops/live-late.ts`), the copy's own stamp taken right after | every rule holds |
| `LateBefore.cfg` | the plan written over whatever is there | `Kept` broken (#2962) |
| `LateStamp.cfg` | the copy's own stamp taken after the history's commit | `Noticed` broken: a write made during the commit taken for its own |
| `LateWitness.cfg` | the code | `NoLate` broken: a write lands between the plan and the write |

**Copies in two formats** (`formal/sync/Formats.tla`, alone with `node formal/sync/check.mjs Formats`; `test/sync-formats.test.ts`, more with `SCHEDULE_SEEDS`, `SCHEDULE_STEPS`): one copy converts the project to today's format while others edit the old files. **`Lands`**: once quiet, every edit is in the project; **`Up`**: its format never goes back; **`Settles`** (liveness): a refused change is taken in the end.

| Config | Models | Expected |
| --- | --- | --- |
| `Formats.cfg` | the code: the room takes a change only in its format and a conversion only of its newest revision (`core/format-version.ts` `inDate`); a copy merges with every side in one format (`ops/live-format.ts`) | every rule holds |
| `FormatsTake.cfg` | the room before: any change taken | `Lands` broken |
| `FormatsRev.cfg` | a conversion of an older revision taken | `Lands` broken: it goes over an edit made meanwhile |
| `FormatsLevel.cfg` | the copy before: files compared as they are | `Lands` broken |

`Room.cfg` also checks **`Noticed`**: with every write heard, a copy with nothing on its way knows of every file that differs from what the room last agreed. It found two bugs the model could not see while a copy sent whatever differed (below, 5 and 6).

The properties besides `Agree` are checked against an all-knowing copy (ghost variables `took`, `gwait`: which of a copy's changes the room really applied). **`Kept`**: what the room sends never overwrites a change made here that the room does not have, and never leaves as "changed here" a change the room already applied. **`Once`**: the room applies a copy's change only while the copy still stands by it, so never twice. **`Knows`**: the copy's link knows which change it has on its way exactly as the room does. Each part of the fix is needed: without the fence or the dedupe, `Once` breaks; if `state` or `catchup` ignores `last`, `Kept` breaks.

The random test drives the real `RoomCore` and real `LiveSync` copies in temporary folders: layers added, removed, reordered and edited, titles set, socket drops (`DROPS=1`). It checks the same agreement and one more promise the model does not have: **a layer a copy added and kept is never lost**, whatever other copies did meanwhile.

## What it found (all fixed)

1. **A change with media could get its revision after a later one.** `RoomCore.receive` applied a change to the room's files, then awaited `store.bytes` (D1 and the owner's space). A Durable Object takes the next message during such I/O, so a second change could be applied, numbered and sent first. Copies applied them in revision order, the room had applied them in the other, and a property both set ended different in the room (and every new copy) than in the copies that were there. Now `RoomCore.receive` and `Room.webSocketMessage` answer one message at a time. `test/live-sync-order.test.ts` (*a change that waits on the Hub for its media keeps its place*) fails without that.
2. **Two copies adding the first item to an empty list kept only one.** `diff` treated an empty array as one value, so `[] → [a]` and `[] → [b]` were two whole-value sets and the later won. A new scene's first layer, added on two devices at once, lost one. Now an empty array beside an id-keyed one is id-keyed (`#a`, `#b` are added), and clearing a list removes the items it had, not one added meanwhile. Found by the random test (seed 8); `test/sync-patch.test.ts` covers it.
3. **An undo made before the room answered the change it takes back was lost** (#607). `applyRemote` measured what changed here from the shadow, which does not have this copy's change on its way yet; an undo of that change made the disk equal the shadow again, so nothing looked changed, and the room's answer wrote the change back over the undo with no commit. The next redo then recorded the disk as an edit outside MOGA, which empties the redo side: "nothing to redo". Agreement held (every copy had the delete), so neither check saw it. Now `LiveSync.sent` keeps what the change on its way carries, and what changed here is measured from the shadow with it. `test/live-sync-order.test.ts` (*an undo made while the room has not yet answered…*) fails without it.
4. **Across a dropped socket the change on its way was forgotten** (sync.md#reconnect). The hello's answer cleared it, so the copy measured what changed here from the room's files alone, whether or not the room had applied the change. An undo of an applied change was lost again. An applied change was sent again over a later change from another copy. A message still on its way on the old socket could land after the copy moved on. Found by `Reconnect.cfg`. Now a copy has an id and numbers its changes. The room keeps the last number it applied per id, says it in the hello's answer (`last`), and then ignores every number up to the hello's. The copy's link is a state machine (`Link`) that keeps the change _unsure_ until that answer. The `test/live-sync-order.test.ts` tests *the socket dropped…* cover this: the undo and `state` ones fail on the code before.

5. **An edit made again while the first was on its way was never sent.** Another copy's change made the file the room's for a moment, so `applyRemote` took it as no longer changed here; the copy's own first change landed after, and the second edit stayed on that copy alone. Now a file changed here since the change on its way stays changed. `test/live-edit-again.test.ts` fails without it.
6. **A change lost with its socket was not measured again.** The hello's answer (`state` or `catchup`) said the room never applied it, but its files were no longer marked changed here, so the copy kept the value and never sent it. Now they are. `test/live-edit-again.test.ts` (*a change the room never had…*) fails without it.

## Keyframes

An element's keyframes (`anim`, segments with a prop and no id) are said per prop (`@<prop>`, [sync.md#keyframes](../../../docs/decisions/sync.md#keyframes)). **Property: no value's keyframes are put back by an edit or undo of another value's, on any device, and every copy still ends the same.**

```
pnpm verify:keys                                                   # TLA+: formal/keys/Keyframes.tla (about 20 s)
KEY_SEEDS=200 node --test test/keyframe-sync.test.ts               # the real code, new copies and copies from before
```

| Config | Models | Expected |
| --- | --- | --- |
| `Keys.cfg` | the code: three copies editing and undoing two values' keyframes, said per prop | `Agree`, `Kept` hold |
| `Before.cfg` | every copy says `anim` as one value (the code before, and a copy talking to a room from before) | `Kept` broken: one device keys x while another keys opacity, and the later puts opacity back |
| `Mixed.cfg` | one copy from before among new ones; the room sends it the whole array (`legacy`) | `Agree` holds |

Two edits of one value's curve from the same revision (`formal/keys/Ranges.tla`, `formal/keys/Interleaved.tla`, run by the same command; `test/collaboration-keyframes.test.ts`, `test/collaboration-interleaved-keys.test.ts`). Each batch is a list of changed stretches (`core/keyframe-merge.ts` windows); the room keeps both when no stretch of one meets a stretch of the other, else replaces the whole value, says so itself (`over`) and keeps the replaced value in its storage (`hub/room-kept.ts`, `live_sync_status` kept, `live_sync_restore { id }`; a public link's viewer hears none of it).

| Config | Models | Expected |
| --- | --- | --- |
| `InterleavedCode.cfg` | the code: A {1, 3} and B {2, 4} merge per stretch; a clash is kept durably; restarts | `Agree`, `Kept`, `NoSilentLoss` hold |
| `InterleavedTold.cfg` | the code, both batches in flight | `NoSilentLoss` holds |
| `InterleavedBefore.cfg` | one window per batch (before #2044) | `Kept` broken |
| `InterleavedBeforeTold.cfg` | before #2044, in flight: only a sender that heard first kept anything | `NoSilentLoss` broken |
| `InterleavedCells.cfg` | per-stretch merge, nothing kept | `NoSilentLoss` broken |
| `InterleavedHullKeep.cfg` | kept versions, one window per batch | `Kept` broken |
| `InterleavedMemory.cfg` | kept versions only in the copies' memory | `NoSilentLoss` broken by a restart |
| `InterleavedUnread.cfg` | times written in frames on one copy and in seconds on the other compared as bare numbers (#3118 at first; the code merges only one unit) | `NoSilentLoss` broken: stretches that meet are merged, and nothing is kept |
| `InterleavedOff.cfg` | no range merge | `Kept` broken |
| `InterleavedEvict.cfg` | the code, and the room lets a kept version go (past 50, 1 MiB or 30 days) | `NoSilentLoss` broken: the bound, told to nobody |

The model abstracts a curve to four cells and the merge rule to "no common cell" (the code is stricter: touching or widened stretches refuse); it has no size budgets (a value over them is said but kept only in memory), no restore or settle and no resend. Those are checked by `test/collaboration-interleaved-keys.test.ts`.

`Kept` is checked against ghost `want`: per value, what the last change the room applied that meant to edit that value made it. Found on the code before, each reproduced in `test/keyframe-sync.test.ts` (they fail on it): keys on different values of one element at once, an element's first keyframes made on two devices, a value's last keyframe taken away while another device keys, and an undo of a keyframe edit wiping another device's later keyframes (`history.apply` measures with the same `diff`); seed 7 of the seeded test fails too. Not modeled: two edits of one value's keyframes (the later wins, by design); drops and reconnects (`Room.tla`; how a change is said does not change them).

## Reading a result

- `DIFF` on `Room`: the change broke agreement, or the model no longer matches the code. TLC prints the shortest path: read it with the pstack `/statechart` skill and tell each step in the code's words. Reproduce it on the real code the way `test/live-sync-order.test.ts` does before calling it a bug; if it does not reproduce, fix the model, never the property.
- `DIFF` on `Before` that reads `pass`: the model can no longer find the bug it was built to catch. Undo that change.
- A failing seed in the random test prints which promise broke; rerun that seed alone with `--test-name-pattern="seed N:"`.
- A failing weak-network session (`test/live-weak-session.ts`) prints its `WEAK_SEED=…` replay line and its last events (cuts, offline stretches, restarts, edits by copy).
- When a change to the covered code is intended, update the action it changes in `Room.tla`, one indivisible step in the code per action, with the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Edit` | an operation writing the project on one copy (`LiveSync.noteWrite`) |
| `Flush` | `ops/live-copy.ts` `flush()`: one change in flight (`Link` idle → sending, `waiting`/`sent` its number and value) |
| `Take` | `hub/room.ts` `RoomCore.answer` "change": a number at or below `seen` ignored (answered `ignored` with the fence on the socket it came on), else `applyAll`, `rev++`, `save` (with `seen`), to every joined copy |
| `TakeMedia`, `Number` | the same before the fix: `bytes()` awaited between the files changing and `rev++` |
| `Hear` | `ops/live-copy.ts` `receive()` "applied" (`applyRemote`), "state", "catchup" and its changes (`catching`), then live |
| `Drop`, `Back` | a socket cut (`onclose`, `gone()`: sending → offline unsure; `up` moves to `late`), then `hello` with `copy`, `seq`, and `RoomCore.join` sending `state` or `catchup` with `last`, then the fence |

Assumed and not modeled: one property stands for the project, and a change sets it (the random test covers many properties, id-keyed lists and order); a socket delivers in order, and what a dropped one carried to the room may still arrive later; a copy keeps running (its id and numbers are in memory: a restart is a new copy); the copy's lock (`history.exclusiveDir`) makes reading and writing the disk one step for every program that takes it (`Late.tla` has one that does not).

Sync commit (copy ids and the link state machine): the commit that last changed this line (`git log -1 --format=%H -S"Sync commit" -- .agents/skills/verify-live-sync/SKILL.md`). The model describes the code above at that commit. Move it forward only after you have confirmed that the model still describes the code at the new commit.
