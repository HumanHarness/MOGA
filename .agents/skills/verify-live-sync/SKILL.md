---
name: verify-live-sync
description: Model-check and stress-test that every copy of a live-synced project ends with the same project as its room, whatever order edits, answers and dropped sockets come in. Use when a change touches hub/room.ts (RoomCore.receive, Room.webSocketMessage, join), ops/live-copy.ts (flush, receive, applyRemote), or core/sync-patch.ts (diff, apply), or when two devices, people or agents end with different projects.
---

# Verify live sync

Every copy of a project (a browser tab, the desktop app, a local agent, another person in the same organization) sends what it changed to the project's room on the Hub. The room applies each change, numbers it with the next revision and sends it to every copy; each copy applies what the room sent on the room's files as it last heard them (its shadow) and keeps what it changed meanwhile on top. **Property: when nothing is on its way and no copy has anything left to send, every copy has the room's project.** A break leaves two people looking at different projects with nothing to tell them, and the next new copy gets a third.

Two checks, one per layer:

```
pnpm verify:sync                                  # TLA+: formal/sync/Room.tla, every order in a small model (under a minute)
SEEDS=200 COPIES=4 DROPS=1 node --test test/live-sync-order.test.ts   # the real code, random orders (pnpm test runs 12 seeds)
```

`verify:sync` needs `java`; it uses `TLA2TOOLS=<tla2tools.jar>` when set, else downloads TLC 1.7.4 once to `~/.cache/moga-tla` (formal/tlc.mjs checks its sha256). Each config prints `ok` or `DIFF`; exit 0 when every config gives the result in `EXPECT` in `formal/sync/check.mjs`.

| Config | Models | Expected |
| --- | --- | --- |
| `Room.cfg` | the code: three copies, three edits, one dropped socket and its hello; the room answers one message at a time | `Agree` holds |
| `Before.cfg` | the room before it did: a change with media took its revision only after awaiting `bytes()` | `Agree` broken |

The random test drives the real `RoomCore` and real `LiveSync` copies in temporary folders: layers added, removed, reordered and edited, titles set, socket drops (`DROPS=1`). It checks the same agreement and one more promise the model does not have: **a layer a copy added and kept is never lost**, whatever other copies did meanwhile.

## What it found (all fixed)

1. **A change with media could get its revision after a later one.** `RoomCore.receive` applied a change to the room's files, then awaited `store.bytes` (D1 and the owner's space). A Durable Object takes the next message during such I/O, so a second change could be applied, numbered and sent first. Copies applied them in revision order, the room had applied them in the other, and a property both set ended different in the room (and every new copy) than in the copies that were there. Now `RoomCore.receive` and `Room.webSocketMessage` answer one message at a time. `test/live-sync-order.test.ts` (*a change that waits on the Hub for its media keeps its place*) fails without that.
2. **Two copies adding the first item to an empty list kept only one.** `diff` treated an empty array as one value, so `[] → [a]` and `[] → [b]` were two whole-value sets and the later won. A new scene's first layer, added on two devices at once, lost one. Now an empty array beside an id-keyed one is id-keyed (`#a`, `#b` are added), and clearing a list removes the items it had, not one added meanwhile. Found by the random test (seed 8); `test/sync-patch.test.ts` covers it.
3. **An undo made before the room answered the change it takes back was lost** (#607). `applyRemote` measured what changed here from the shadow, which does not have this copy's change on its way yet; an undo of that change made the disk equal the shadow again, so nothing looked changed, and the room's answer wrote the change back over the undo with no commit. The next redo then recorded the disk as an edit outside MOGA, which empties the redo side: "nothing to redo". Agreement held (every copy had the delete), so neither check saw it. Now `LiveSync.sent` keeps what the change on its way carries, and what changed here is measured from the shadow with it. `test/live-sync-order.test.ts` (*an undo made while the room has not yet answered…*) fails without it.

## Reading a result

- `DIFF` on `Room`: the change broke agreement, or the model no longer matches the code. TLC prints the shortest path: read it with the pstack `/statechart` skill and tell each step in the code's words. Reproduce it on the real code the way `test/live-sync-order.test.ts` does before calling it a bug; if it does not reproduce, fix the model, never the property.
- `DIFF` on `Before` that reads `pass`: the model can no longer find the bug it was built to catch. Undo that change.
- A failing seed in the random test prints which promise broke; rerun that seed alone with `--test-name-pattern="seed N:"`.
- When a change to the covered code is intended, update the action it changes in `Room.tla`, one indivisible step in the code per action, with the code reference in its comment.

## Coverage

| Model part | Code |
| --- | --- |
| `Edit` | an operation writing the project on one copy (`LiveSync.noteWrite`) |
| `Flush` | `ops/live-copy.ts` `flush()`: one change in flight (`waiting`, what it carries `sent`) |
| `Take` | `hub/room.ts` `RoomCore.answer` "change": `applyAll`, `rev++`, `save`, to every joined copy |
| `TakeMedia`, `Number` | the same before the fix: `bytes()` awaited between the files changing and `rev++` |
| `Hear` | `ops/live-copy.ts` `receive()` "applied" (`applyRemote`) and "state" |
| `Drop`, `Back` | a socket cut either way (`onclose`), then `hello` and `RoomCore.join` sending the whole project |

Assumed and not modeled: one property stands for the project, and a change sets it (the random test covers many properties, id-keyed lists and order); catch-up from the room's log (`since`) is modeled as the whole project; a socket delivers in order; the copy's lock (`history.exclusiveDir`) makes reading and writing the disk one step.

Sync commit: the commit that last changed this line (`git log -1 --format=%H -S"Sync commit" -- .agents/skills/verify-live-sync/SKILL.md`). The model describes the code above at that commit. Move it forward only after you have confirmed that the model still describes the code at the new commit.
