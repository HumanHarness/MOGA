# Live sync decisions

Status: decided 2026-12-06, built and deployed; it replaced [auto sync](hub.md#auto-sync-save-and-take-in-never-merge).

A project with live sync on is one document that every copy of it edits at once: the desktop app, the browser, two tabs of one browser, a local agent working through `moga mcp`. A change made in one shows in the others within a fraction of a second, its media follows with a progress bar, and its chats are the same chats everywhere. The person never settles a sync conflict and never sees two copies of a project side by side.

<a id="room"></a>

## One room per project, and the room decides

Each project with live sync on has one Cloudflare Durable Object, its **room**, on the Hub (`hub/room.ts`). Every copy keeps a WebSocket to it. A copy runs an operation as it always does, through `ops/registry.ts` on its own files; what the operation changed is then sent to the room as changes per property (`core/sync-patch.ts`): a property set or removed, a file made or removed, an item of an id-keyed array (a composition's scenes and layers, addressed by their `id`) added, removed or moved. The room applies the changes it receives one message at a time and sends what it applied to every copy. Each message raises the project's **revision** by one; a copy that sees a gap asks for the whole project again. A copy sends one message at a time and waits for the room's answer before the next, so a change is never sent twice and never lands after another copy's later one.

A copy shows its own change at once and does not wait for the room. When the room's order differs, the copy takes the room's result. Two changes to the same property of the same element are decided by the room: the one it receives last wins, and every copy sees that at once. Changes to different elements or different properties never conflict.

Why the room decides and not a CRDT: MOGA's edits are few and coarse. Most come from agents as whole operations, not from dragging a timeline frame by frame, and every operation is already a named, logged commit in the version history. Server order with last-writer-wins per property is what Figma does for the same reason. A CRDT (Yjs, Automerge) would make the document a CRDT structure instead of the JSON that is the truth ([document model](document-model.md)) and buys merging after long offline divergence, which [offline replay](#offline) settles another way.

Why a Durable Object now: [auto sync](hub.md#auto-sync-save-and-take-in-never-merge) rejected a live connection because a plain Worker keeps no long-lived socket. A Durable Object does, and it serializes every change to one project in one place.

Why the room applies changes and does not run operations: an operation reads the project, the MOGA home and the repo's files, and some need a browser, esbuild or `node:vm`; running the registry in a Worker means building the web version's in-memory file system there, compiling every schema ahead of time and leaving those operations out. Changes per property need none of that, and every copy already runs every operation. The room checks who sends a change, not what the change means: a copy is trusted with its owner's project as their own computer is.

### Compatibility of private saves

A conversion can reach a live room before the next private save. A new save can also reach the Hub before any device joins. When promoting a private snapshot the room checks the saving client's declared `projectFiles` and `projectSources` capabilities against both the live files and the latest private manifest, in the same turn as the base check. An older client can still save a JSON project it understands. When either source requires an upgrade, the Hub refuses the older save with HTTP 409 and leaves the current snapshot in place. Force bypasses only the base check. A public snapshot does not advance the private project. [Collaboration checks](../agents/collaboration.md) cover both orders.

<a id="what"></a>

## What syncs

- **Through the room, live:** `moga.json`, compositions, assets, locales, component sources, source packages, layer presets, named token files, taste, library filing, [project branches](#project-branches), and chats (`chats/<id>.json`).
- **Through the cloud save's chunks, with progress:** media (video, pictures, sound) and package images and fonts. See [media](#media).
- **Never:** renders and everything under `out/`, the MOGA home, API keys.
- **Never either: what one person is looking at.** The playhead, playing or paused, a scrub, the selection, zoom, the open tabs, compare, the curve area, the listening volume and a value still held under the hand ([held values](studio.md#held-values)) are each copy's own: in the Studio's memory or its device storage, never in a project file, so never a change to the room. A value is sent once, when the hand lets go. If copies ever show each other where they are (a presence: who is watching, at which moment), it goes through the room as a passing message, as upload progress and a growing turn do, never stored and never a revision.

### Protect files an older copy cannot read

An older copy can remember a file in its last agreement without writing it to disk.
On restart it interprets the missing file as a deletion. A client update alone cannot
protect a project while that older copy is still running.

The Hub checks the `projectFiles` capability against the file kinds marked in
`ops/sync-kinds.ts`. An editor advertises support when joining, resyncing and sending
each change. JSON projects that use only older file kinds still accept older editors.
After conversion the room tells an incompatible editor to update before it receives
the change removing the JSON. The room refuses a stale batch as a whole, including
on reconnect. A compatible editor can still deliberately delete a composition.

On the first restart with an old agreement, a new editor requests full state if a
newly understood file is missing. It keeps the other offline edits. Once the copy
has recorded the capability in its agreement, a missing file once again counts as
a local deletion.

When an older room has no record of project dependencies, a copy may fill a gap
from its own verified cloud save. Flat files must match the save for that room.
An entirely absent source package must match the package hash in both project
records. Never combine a partial package with another version. Existing room
files win over stale snapshot bytes, including on restart with a 0.3 agreement.

The Hub remembers the first dependency change even after the last such file
is removed. Later joins and concurrent attempts to restore from an old save
must respect that deletion. Start the upgrade with a complete copy. If the
only available save is incomplete, restore missing sources explicitly before
continuing to edit.

Deploy the Hub guard before enabling conversion. Update every device used to edit a
project, including development builds that predate this capability. Keep a complete
cloud save and verify the project opens and compiles on another device. An older Hub
can still accept a deletion from an old client.

<a id="project-branches"></a>

### Project branches and chat replay

A private cloud save and the live room carry `.branches/objects/<sha256>.txt` and
`.branches/records/<sha256>.json` as whole UTF-8 strings. The hash covers the exact bytes.
Formatting a record as JSON or merging a TSX source would change those bytes. Each new version adds files.
A pull keeps locally added records, so concurrent edits can coexist. A live copy keeps its own undo history.

The first branch write, cloud save or live connection on an upgraded copy brings in its old
`history/branches/` data. Keep those originals and the local migration markers on that device.
An older client cannot show the new versions. To bring over branches made before this change,
open the original folder with an updated client and sync it. Update the Hub first, then update each editing client.
An older client may try to remove branch files it cannot read. The updated room rejects such a change.
To switch projects from a folder with its own branches, use `cloud_open` in a separate folder.
Public links and Marketplace project packages
exclude the hidden branch files even when a link includes history and chats.

A completed chat can reopen a [comparison](document-model.md#project-branches) on any copy with the referenced
versions. The comparison records the order, names, versions and start time. Playback and selection remain local.
If a version or dependency is missing, replay fails instead of showing a newer picture.

<a id="opt-in"></a>

## Every cloud project is live, with no switch

Every cloud project is live-synced, as a Figma file is: a project saved to the cloud, or opened from it (`cloud_open`), syncs through its room from then on, and its cloud project is its room, so opening it on another computer joins the same room. There is no switch to turn it off and no account setting for every project. A project never saved to the cloud stays on this computer only and is never synced; that is how a person keeps a client's project off the cloud. `live_sync { on: true }` puts a project in the cloud (saved first, with progress) and `room` joins another copy's room; `on: false` is refused for a cloud project.

How many devices edit a project at once is its owner's plan's ([plans](hub.md#plans)): Free edits on one device at a time, the paid plans on several. A device is a MOGA home (`ops/device.ts`): the desktop app and the agents working through its own `moga mcp` are one device, a browser is another, and an agent signed in to the account on another machine is another.

Why always on: the room is the one place that can hold a project to one editing device, keep two copies from ever diverging, and show a [public link](hub.md#public-shares) the project as it is now; a switch would leave projects that have none of that, and a conflict to settle where a room would have none. Why it costs little: a room exists only once a copy connects, and it hibernates between messages (Cloudflare bills its time only while it runs), so an idle cloud project costs its storage alone.

_Changed 2026-12-07, replacing "live sync is off by default, turned on per project or for every project": a switch per project and an account setting (`set_cloud_sync live`) are gone, and a project turned off before is live again once it is open in the app._

<a id="create"></a>

## Making a cloud project: listed only once its first save lands

Decided 2026-12-08, after a project made by the Hub's MCP server ([remote MCP](#remote-mcp)) was listed but would not open ("this cloud project has no snapshot yet"). MOGA opens a cloud project from its newest save and then joins its room (`ops/cloud.ts` `cloudOpen`), so a project with no save opens nowhere. Every way to make one did it in two steps with a gap between them: the app, `cloud_save`, the CLI and `moga mcp` (`cloudSave`) make it (`POST /v1/projects`: its record and its place in its space's list), then send its chunks and save; the MCP server's `create_project` made it, wrote its room, then saved. A maker stopped between the steps (killed, offline, its quota refused, or a Worker cut off) left a project that every device of the space listed and none could open, counted against the plan's projects; the app deleted one only when it saw the error itself (`setLiveSync`, `deleteUnmade`).

So:

- **A project is listed, and counted, only by its first save.** `POST /v1/projects` makes its record (its id, whose it is, its life) and checks the plan's count, but adds it to its space's list only when its first save lands, which counts it again in one step of the space, so two made for the last place cannot both take it: the later first save is refused and its project let go. Until then no list shows it and nobody else can open it; its maker, who knows its id, saves to it as before.
- **A day after making, its room settles it** (`hub/room-meta.ts` `MetaCore.settle`, the alarm set when its record is made). Never saved, and its room holds documents (an agent wrote them, and its save was refused): they become its first save (`hub/room-keep.ts`), which lists it, whatever the plan's count says, because it is the person's work. Never saved and its room holds nothing: it goes the way of a deleted project. Saved, but its maker stopped before its space listed it: it is listed now. A maker that comes back after it was let go has its save refused and makes another project (`cloudSave`).
- **Opening from the room instead was the other way, and is not enough.** It covers the MCP server's projects, whose room holds the files, but not the app's: made, then stopped before its save, it has nothing anywhere.
- The MCP server's `create_project` saves before it writes the room, and `open_in_moga` saves a project of its own that has none (a project made before this change).

Checked (`formal/create/Create.tla`, `pnpm verify:create`) for both makers stopping at any step, coming back or not, with anyone of the space opening any listed project at any moment: every project a list shows opens (`ListedOpens`), nothing an agent wrote in a room is let go with it (`KeepsWork`), and in the end no record is kept without a save (`NoGhost`). Listing at making breaks `ListedOpens`; opening from the room instead still breaks it for the app's maker; never settling an unsaved record breaks `NoGhost`; settling by letting every unsaved record go breaks `KeepsWork`.

<a id="join"></a>

## Joining: the room's project, or what changed since

The room keeps the project as it is now, per file, in its own storage: that is always its newest snapshot, so a copy that joins never replays history. It also keeps its last 1,000 changes.

A copy that opens the project says which revision it has, if any:

- **Nothing** (a new device, a new tab): the room sends the whole project. Until it arrives the copy is _joining_: it shows "同步中" and takes no edits.
- **Revision N, still among the last 1,000**: the room sends the changes after N, in order, in one message; changes broadcast meanwhile come behind them. A copy that has the project (the desktop app) shows its own copy at once; what the person changes meanwhile stays on disk and is sent once caught up, so it lands after.
- **Further behind** (or a catch-up over 4 MB): the whole project, with this copy's own changes kept on top.

_Changed 2026-12-06, replacing "the room writes a snapshot to R2 every 200 changes": once the room applies changes per property (#room) it holds the whole project at every revision, so a separate snapshot would only be a second copy of it._

<a id="layers"></a>

## Three layers, one state machine across them

A cloud project lives in three places at once, and each holds something different:

| Layer                | Where                                                                         | Holds                                                                                                                                                               | Changes when                                            |
| -------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Copy**             | each device: the desktop app's folder, a browser's storage (OPFS)             | the project's files as this device has them (`disk`), what it last agreed with the room (`shadow`, kept in the MOGA home), the change on its way                    | an operation runs here, or the room sends a change      |
| **Room**             | the project's Durable Object (`hub/room.ts`), its own SQLite storage          | the documents as they are now (every revision, the last 1,000 changes), the pointer `{ $bytes }` of each media file, who edits and who reads                        | a copy's change is applied, one message at a time       |
| **R2 and the space** | R2 chunks by hash (`hub/projects.ts`), the owner's space (`hub/space.ts`), D1 | each media file's bytes in 32 MB chunks; which scopes hold them (a reservation, the room, a cloud save); the cloud saves; the project's life (live, deleting, gone) | an upload, the room linking a file, the sweep, a delete |

The room never writes the documents to R2: it is where they live (_changed 2026-12-06_, [joining](#join)). R2 holds media bytes and the cloud saves a person makes. A copy opening a cloud project gets the documents from the room and then fetches the media the room names from R2 (all at once on the desktop, when needed in the browser). A media file goes the other way round: its chunks to R2 first, then the change naming it to the room, so no copy hears of bytes it cannot fetch.

```mermaid
stateDiagram-v2
  direction LR
  state "Copy (each device)" as copy {
    local --> joining: cloud save (A) / cloud_open (B)
    joining --> live: room answers hello
    live --> offline: socket drops
    offline --> live: hello again: own changes on top
    live --> local: told "deleted"
    offline --> local: hello refused: "deleted"
    state live {
      edits --> reads: plan full / downgrade
      reads --> edits: a place frees / upgrade
    }
  }
  state "Room (Durable Object)" as room {
    empty --> project: first copy's upload (its seed)
    project --> project: change applied (rev + 1)
    project --> purged: delete
  }
  state "R2 + space" as r2 {
    none --> reserved: reserve size
    reserved --> stored: chunks uploaded
    stored --> linked: room names the file
    reserved --> none: lapses (a day)
    linked --> swept: nothing holds it
  }
```

The first time a project goes to the cloud, its device saves it (a cloud save: its files in R2, listed in its room), joins its room and, finding it empty, sends its whole project as its first change (its seed). Another device opening it takes the room's project; if the room were still empty, it would start it from the same save. A copy that joins a room with a project before agreeing on one with it (just saved, just opened, or its first upload cut off) keeps what changed here since it started on top of the room's project (`base` in `ops/live-copy.ts`, kept with what it agreed while its first upload is not in the room). Before, it took the room's project whole, and an edit made between the save and the room's answer was lost.

Each layer has its own model (`formal/sync`, `access`, `media`, `delete`, `presence`, `opfs`, `held`, `keys`); `formal/system/System.tla` (`pnpm verify:system`) checks where they meet, with a desktop that makes the project and a browser that opens it, edits online and offline, a media upload, the plan going up and down, the sweep and a delete:

- never more devices edit than the plan allows (`WithinPlan`), however drops, rejoins and downgrades interleave;
- nothing a reader sends lands, its change sent before it heard it was demoted included (`ReaderNoEffect`);
- the room never names media R2 lacks, whatever a lapse, the sweep, a demotion or a delete did meanwhile (`NoDangling`);
- a deleted project leaves an empty room nobody is in and nothing held (`DeletedEmpty`);
- the first upload never loses the project (`ProjectKept`), and no edit is taken off a disk before the room had it (`NoLostEdit`);
- a first upload never lands over a project the room has meanwhile (`SeedFirst`);
- copies with nothing to send have the room's documents (`Agree`).

A config per guard shows each fails without it (upload first, the sweep's guard on reservations, the room's filter of readers, its recheck of the plan, its fence after a delete, a seed from the copy, the copy's `base`, the room's refusal of a late seed). Two copies whose hellos both found the room empty, within the moment before the first one's seed lands, would both seed it, the second's whole files over the first's later edits (`DoubleSeed.cfg`). So a copy's first upload says so (`seed`), and the room takes it only while it is still empty; otherwise it answers with its project (`state`, `refused`) and fences the upload's number, and the copy takes that project with what changed here on top, as a join does (`SeedFirst`).

<a id="offline"></a>

## Offline replay

A copy that loses the room keeps editing; its changes queue in order. On reconnect, however long it was away, it catches up and then sends its queue. Each queued change is applied against the room's document as it is now: a property someone else set since is overwritten by this later change, and a change to an element that no longer exists is dropped, so is one to an element removed and made again under its id since (the room stamps each item of an id-keyed array with the revision it was made at, `$born`, and a change says the stamp it saw; [tsx-format](tsx-format.md#recommend)). The person sees "N 处修改没能应用" when any were dropped; they stay in this copy's history and can be brought back.

For a few collections the unit of an edit is smaller than the file or array. Two people can post the first replies on a piece of feedback, add different tags, or create the same language file with different translations. Keep both contributions. Replies have their own ids. A change to tags says which names were present before the edit so that it removes only the names the writer took out and adds only the new ones. Two first translations of the same string still follow room order. First read marks in `library/reads.json` combine by reader and feedback id. Browser tabs use the same rules when merging their local files.

A writer sends an ordinary patch with an optional merge instruction for these cases. The room resolves it against the current document and stores and broadcasts the resulting patch. A reader applies the published value, including during catch-up. A Hub predating this change can still apply the ordinary patch. Deploy the Hub before relying on the new writers. Existing documents need no conversion.

**Nobody is overwritten without knowing it** (`ops/live-over.ts`). When a value this copy changed while away was also set by another copy meanwhile, this copy's change still wins (it comes later), but it says so: its change carries which values it set over newer ones and whose they were (`over`, passed on by the room), and both devices are told once, "离线时改的 N 处覆盖了 Desk 后来改的值" here and "Laptop 离线时的修改覆盖了你后来改的 N 处" there. Each side can put the value it lost back with one press (改回对方的 / 改回我的, `live_sync_restore`), which is an edit like any other and syncs. Two copies online that change one value within the same moment are told the same way.

**The room says what it replaced, and keeps it** (`hub/room-kept.ts`, #2044). A sender knows it overwrites only when it heard the other change before sending; with both changes on their way, or its answer lost, it cannot. So the room judges too: a curve change whose hint differs from the value now and does not merge, or a plain value another copy wrote over after the revision the change was made on (its TSX base, `tsx.rev`), is a value replaced. Another copy wrote over it when it wrote that place, inside it, or the whole value of a place holding it; reordering the items that hold it, adding one beside it, or moving the element that holds it, is not a write over it (as `undoConflict`). A change the room applies at an element's new place (relocate, `core/tsx-refactor.ts`) is judged there: the room reads its log with each write followed through the moves after it, as relocate follows the late change (`followed`), so a value set and then moved by one copy is replaced, and said, when another copy that saw neither sets it; and what a change says it sets over is named at the place the room applied it (`movedOver`), which the copies read and put back. Only JSON and TSX trees are judged, on whichever side of the change has the file (a whole file deleted over another copy's edit is kept whole): a media or text file keeps the media path's own rules ([media](#media)), and a kept value is never written back into one. The room adds it to `over` (naming the device of the last write there) and keeps the replaced value in its storage (`k:<id>`, in the same write as the change): `{ id, file, path, value, base, rev, at, by, replacedBy }`, for 30 days, at most 50 and 1 MiB in all (the oldest let go first), at most 32 values and 256 KiB with one change, so the change as the room logs and broadcasts it stays far under a Durable Object value's 2 MB. A value over 64 KiB, or past a change's budget, is said (`over`) but not kept: the copies told keep it in memory and put it back from there, until they restart. `by` is the device of the last write there in the room's log since the change's base (or its last 200 changes when it names none, and none once the log no longer reaches back, 1000 changes); a value whose writer is outside that is kept without a `by`, and only `id` reaches it (no device is told of it as its own). A value let go after 30 days, past 50 or past 1 MiB is not said again and can no longer be put back: the bound is the decision. Every join says the list (`kept` on `state` and `catchup`), each applied change the values it added (`kept`) and let go (`settled`), so the list outlives a restart of the room or a copy, and reaches a copy that joined later. `live_sync_status` lists them (`kept`, without the values) and says `over` from them for the device whose value it was, with their ids (`over.ids`). `live_sync_restore` with no id puts back exactly what `over` counts, one way only: the values told here (this device's that another replaced, or another's that this device's change replaced, whichever was said last), or after a restart this device's values another replaced, never the other way as well, which would undo this device's own later edits; `id` or `ids` put back those from any device. The Studio says a notice once per kept value on a device (`moga.sync.over-seen`, by cloud project and id, 30 days, read before any notice is judged or the map written), not again at each launch; its action puts back the ids it showed, or with no id when some of what it counted was told but not kept. `over.n` counts places, as many as a restore puts back. A public link's viewer hears neither `over`, `kept` nor `settled`: the replaced values and device names are for the project's editors. A curve keeps the curve both sides edited (`base`), so putting it back brings only its own stretches: all of them when they no longer meet the other's, else over the other's only where they clash. The change that puts it back says which kept values it settles (`settle`), and whatever it replaces in turn is kept the same way; the device that chose to put it back is not told again, the other is. A JSON-only send names no base, so a plain value there is still judged by its sender only. Older copies ignore `kept`; an older room keeps nothing, and a copy then puts back what it kept in memory, as before.

What `formal/keys/Interleaved.tla` proves and what it leaves out: it abstracts a curve to four cells of separate influence and the rule to "kept when no cell is changed by both"; the code is stricter (touching or widened stretches refuse a merge), which only makes more values replaced and kept. `NoSilentLoss` (a done writer's stretch is in the room or in a kept version) holds for the model with durable keeping. The model has no size budgets, no putting back or settling, no resend, and lets nothing go unless asked: `InterleavedEvict.cfg` lets the room let a kept version go and shows `NoSilentLoss` broken, which is the bound above (50, 1 MiB, 30 days), not a told loss. A value over a budget is told (`over`, checked by `test/collaboration-interleaved-keys.test.ts`) but kept only in the told copies' memory.

Why not keep the newer value and ask: that would make a copy's edits depend on whether it was online when it made them, and hold changes back until someone answers; a later change winning per property is the rule everywhere else (#room), so it stays, and what is lost is said and recoverable instead.

Why: replaying operations per property needs no merge of files, so there is never the auto-sync conflict that opens two copies side by side.

<a id="reconnect"></a>

## Reconnect: the room says whether it applied the change on its way

A copy sends one change at a time and waits for the room's answer. When the socket drops in between, the room may or may not have applied that change, and the copy used to forget it on the hello's answer: it measured what changed here from the room's files alone. So an undo of the change made in that window was overwritten by it, a change the room had applied was sent again over a later change from another copy, and a message still on its way on the dropped socket could land after the copy had moved on.

Now:

- **A copy has an id for as long as it runs and numbers its changes.** Its hello says both (`copy`, `seq`: the last number it gave). The room names the copy by its id, not by its socket, unless someone else signed in with that id.
- **The room keeps, per copy id, the last number it applied** (`s:<id>` in the room's storage, written in the same write as the change), so it outlasts the room's restarts. An id not heard of for 30 days is let go.
- **The hello's answer (`state` or `catchup`) says that number (`last`).** Then the room fences every number up to the hello's `seq`. A change with a number at or below the fence is ignored: a resend, or a message still on its way on a socket the copy gave up.
- **The copy's link is one state machine** (`ops/live-copy.ts` `Link`: connecting, catching, idle, uploading, sending, offline, error, with the moves allowed from each in `LINK`). A change on its way when the socket drops is _unsure_ until the answer comes. If it was applied, it is in what the room sent, and what changed here is measured from the room's files with it (an undo of it counts as a change). If not, it never will be, and what is still on disk is measured again and sent.
- **Mixed versions.** A copy from before sends no id: the room names it by its socket and keeps no number, as before. A room from before ignores the id and answers without `last`: the new copy measures from the room's files alone, as before. Neither side breaks; the protection holds only when both are new.
- **A copy whose process ends with a change on its way comes back as the same copy** (_changed 2026-12-12_; before, the id and number lived only in memory and a restarted app was a new copy, so the room never fenced the old id and a change still on the wire could land after the copy had measured it again, `Forget.cfg`). Where one process is a computer's one copy of a project (`moga serve`, the phone app's engine), it keeps its id, its last number and the change on its way in the MOGA home (`sync/<room>.copy.json`, `ops/live-keep.ts`) and sends that change only once it is kept there to stay (the phone's engine writes it through to browser storage at once, not at its next mirror). Started again, it says hello with them, so the answer says whether that change landed, as after a dropped socket. Once its fate is known the record is kept without it, before anything else the room sent is written. A record older than what the room applied from that id (its last write lost) numbers on from the answer's `last`. A browser tab keeps none: the other tabs of the browser share its storage and would claim the same id. This matters on a phone, whose system ends an app in the background as a matter of course.
- **A write the folder's watcher never reported still goes** (_changed 2026-12-12_). On a Mac the recursive watcher (FSEvents) drops some of a burst's events, more so with several watchers in one process; a copy that sent only what it heard of kept a missed edit for good, every copy "live" at the same revision and different. Each copy keeps its synced files' stamps (size, time, inode; `ops/live-stamps.ts`) and looks at all of them again whenever anything is heard in the folder (an operation's lock, its commit), and every three seconds when nothing is: a changed, new or removed file is taken as written here. It looks too before it measures what the room sent against what changed here (`applyRemote`, the hello's answer): a missed edit was otherwise written over by the room's next change to the same file, lost on this copy and never sent. Since the same day there is no folder watcher at all, on any system (below). Checked in the model (`DeafFull.cfg`, `DeafQuit.cfg`, `DeafFail.cfg` keep every rule and `Converge`, every edit reaching every copy; `Deaf.cfg`, the code before, and `DeafSend.cfg`, the stamps looked at only before a send, break `Kept`, and `DeafLate.cfg` `Converge`) and on the real code on every system: `test/monkey-sync.test.ts` runs its copies behind a watcher that loses 30 % of events and delays or repeats others (`MONKEY_DROP`), which the code before fails within a few steps.
- **Live sync hears of writes without watching the folder** (_changed 2026-12-12_). A folder watcher differs per system (FSEvents drops events, Linux's inotify stops hearing a folder put in place by a rename, Windows has its own) and was the one part of live sync that was not the same everywhere. Now every change made under the project's lock (`history.exclusiveDir`: every operation, in any process, and an agent's own file tools) stamps `history/written` when it ends (`ops/write-signal.ts`); live sync in the same process hears it at once, in another (the CLI, an agent's MCP server) within a quarter second, by that one file's stamp. A write outside MOGA (an editor, git, Finder) is found by the copy's own look at its files' stamps every three seconds. A look checks file stats and hashes recent files up to 2 MiB through the first look after the clock tick, since equal-size edits can share both timestamps; a project so large that a look takes long is looked at less often (30 times the look's time, at most a minute apart). What is read is only what a stamp says changed, and what is sent only what differs from what the room agreed. Not done: a content check of every file on reconnect, for an edit that keeps size and time (`cp -p`): marking every file as written there would put this copy's files over what the room changed during the gap.
- **The answer says what was applied, never the fence** (`Seen.done` beside `Seen.seq`). Before, it said the fence the last hello raised: a copy whose hello's answer was lost too (two drops in a row) said hello again with the same number, heard that number back, took its change as applied, and never sent it. A record kept before this has no `done` and is read as its `seq`, as before.
- **A room that fails part way through a change applies none of it.** When the Hub's count of the change's media (`bytes`: D1 and the owner's space) or the room's own write throws, the room puts its files, revision and record of the copy back as they were and answers `{ t: 'error', code: 'retry' }`; the copy lets the socket go and says hello again, and the answer says the change never landed, so it is sent again (later each time the room keeps refusing, `ops/live-answer.ts` helloWait). Before, the files kept the change in memory with no revision, no broadcast and no answer: copies that joined then saw it and copies already in did not, a restart of the Durable Object lost it, and the copy that sent it waited in `sending` for as long as its socket stayed open, every later edit behind it while the Studio said live. A copy from before hears `retry` as any error: it stops syncing and says so, instead of waiting in silence.
- **A copy waits for an answer at most a minute** (`ANSWER_MS`). A room that fails without any answer is given up, and the copy says hello again. This is the last resort, not the fix: a copy that waited on a change the room silently gave up still measures its edits from that change, so an undo of it made meanwhile goes over another copy's later value (`Silent.cfg`), which is why the room answers `retry` whenever it can.

Checked for every order in a small model (`formal/sync/Room.tla`): `Quit.cfg` and `QuitTwice.cfg` let a copy's process end at any moment and start again from what it kept (what it agreed with the room maybe some revisions older) and keep every rule; `Forget.cfg`, a new id each start, breaks `Once`. `Reconnect.cfg`, the code before, breaks `Once` (and `Kept`, checked alone). `Room.cfg`, the code, keeps `Agree`, `Kept`, `Once` and `Knows`, and the room's memory is its storage (`InStorage`). `Fails.cfg` lets the room fail once while handling a change and keeps every rule, with no copy waiting for good (`Answered`); `Ghost.cfg`, the room before, breaks `InStorage`; `NoWatchdog.cfg` breaks `Answered`. `TwoDrops.cfg` (two drops in a row) keeps `Kept`; `FencedLast.cfg`, the answer saying the fence, breaks it. The real code is tested in `test/live-sync-restart.test.ts` (killed before the answer came, killed with the change still on the wire, a record left behind) and in `test/live-sync-order.test.ts`: a drop before the room applied the change, a drop after it applied it but before the answer arrived (with an undo, a later change from another copy, and a room restart), and a resend; and in `test/live-sync-fail.test.ts`: a failed count of media or write, a room that never answers, and a hello said twice.

<a id="keyframes"></a>

## Keyframes: each value's keyframes are a property of their own

An element's keyframes are its `anim`, an array of segments (`{ prop, from, to, at, ease }`) with no id of their own. Editing one value's keyframes (a keyframe set, moved, eased, split or removed, in the Studio's keyframe row and popover or with `set_param` from an agent) rewrites that value's segments and leaves the others as they are on that copy's disk. Changes used to say such an array as one value, so two devices keying different values of one element at once (or one keying while the other took a value's last keyframe away) kept only the later: it put the other value's keyframes back as its copy had last seen them, on every copy, with nothing to tell anyone. An undo of a keyframe edit did the same to another device's later keyframes, since undo takes a commit back with the same changes (`history.apply`).

Now:

- **An array whose items all have a `prop` and no `id` is addressed per prop** (`core/sync-patch.ts`): `@<prop>` names that prop's segments, in their order; a change sets or removes them together, and the props' order is a change of its own (`order` with `@<prop>` names), as with id-keyed items. An element's first keyframes make its `anim`; taking its last away removes the segments and then the array only when nothing is left in it (`del` with `empty`), so another device's keyframes added meanwhile stay. Segments of one prop not kept together are said as one value as before, so every copy still ends the same.
- **Two edits of one curve** can keep both recordings when their influence on the curve is provably separate. The copy supplies the prior curve as an optional hint. The room compares it with the proposed and current curves, including interpolated frames outside the edited stops. The room publishes the resulting value so older readers can use it. Each side's change is a list of stretches (`core/keyframe-merge.ts` windows): the runs of stops not left alone, split where both curves move between the same pinned values with no stop between, and widened to the neighbouring stops where an ordinary key edit changes the interpolation. Two offline batches with interleaved ranges (A records 1 and 3, B 2 and 4) keep both, in either order, as long as no stretch of one meets one of the other's. The result is the base outside every stretch, each side's stops inside its own. Undo compares the same stretches, so each author's undo takes back only its own (`ops/history.ts`, `separate`). Touching or overlapping stretches, expressions, eased keys and an old client (no hint) keep the whole-property rule, and the room then keeps what it replaced (below, [offline](#offline)). A reversal in flight can pass only if the room can prove independence from each intervening peer write. See `formal/keys/Ranges.tla`, `formal/keys/Interleaved.tla`, `test/collaboration-keyframes.test.ts` and `test/collaboration-interleaved-keys.test.ts`.
- **Mixed versions.** A copy says `keys` in its hello and the room says `keys` in its answer. A copy talks per prop only to a room that said so; to a room from before it says the whole array, as before. A copy from before (no `keys`) hears a change said per prop as the whole array as the room has it right after (`legacy` beside the message, `hub/room.ts` legacyChanges), and a catch-up holding one comes to it as the whole project. Deploy order does not matter.

Checked for every order in a small model (`pnpm verify:keys`, `formal/keys/Keyframes.tla`: three copies editing and undoing two values' keyframes; `Before.cfg`, the code before, loses one; `Mixed.cfg`, a copy from before among new ones, agrees) and on the real code (`test/keyframe-sync.test.ts`, with seeded random edits on new copies and copies from before; `test/sync-patch.test.ts`).

<a id="undo"></a>

An explicit TSX rename or move of a single subtree can carry an independent attribute edit across the change. A copy remembers the relocation while its batch awaits acknowledgement. A reused identity, a deletion or ambiguous structure cannot establish a relocation. Matching the contents of two elements alone would attach edits to unrelated work. See `formal/tsx/Refactor.tla`.

## Undo is per copy

On the desktop a multi-file reversal can be interrupted between file replacements. The recovery record belongs to this device in the MOGA home, outside project history and outside the files carried by the room. Under the project lock, the complete history entry determines whether to finish cleaning up or roll back the partial replacement. A file changed independently on disk must survive recovery. This mechanism covers a process exit with the same local project, history objects and home. Browser storage has its own mirror and failure handling.

Undo is itself a change and syncs like one. Each copy (each device, each tab) undoes only the changes made on it, its agents' included, never another device's. _Changed 2026-12-06, replacing "never an agent's": Cmd+Z taking back an agent's change that went wrong is what the person wants._

A synced commit or a commit from another device leaves the local redo stack intact. An undo or redo targets the last effective local step. The original commit names the step. Each subsequent reversal uses the changes the previous reversal actually made. Both the preview and the operation skip fully superseded steps. A new local edit clears redo.

For example, Alice changes a rectangle's width, height and radius in one operation. Bob changes the width. Alice undoes her edit and keeps Bob's width. Bob changes the height. Alice redoes her edit and only the radius moves. This is tested through two live copies in `test/live-undo.test.ts`.

For JSON and TSX, check both the value now and later remote changes to overlapping paths, including a value changed back. Keep a file edited elsewhere when a whole replacement, deletion or parse failure makes a safe reversal impossible. An untouched file can return byte for byte. Prepare the changes together and roll back prior replacements on a write failure. A process killed mid-write still has no cross-file crash transaction. Restoring a specific version remains a separate, deliberate action.

This follows [Yjs on tracking origins](https://docs.yjs.dev/api/undo-manager) and [Figma on deriving redo from undo](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/). MOGA applies these principles to its existing commit log.

### A reversal on the way to the room

A second copy can edit a field while the first copy is already undoing it. The first copy has yet to hear that edit. It marks which patches in its send came from an undo or redo and the room revision they rely on. The room checks the intervening changes before applying those patches. An overlapping edit by another copy wins even when the value changed back. The rest of the reversal and explicit edits in the same send can still land.

If the room no longer has the full interval, it drops the guarded patches. The acknowledgement counts dropped changes and the sender records any correction as synced. A peer can write the exact value the reversal would have restored. A local history record keeps the superseded paths even if the bytes already match. For a full state after a lost acknowledgement, the room retains the skipped patch indexes with the last accepted sequence for that copy. The copy keeps the pending reversal with its agreed state so that a retry cannot silently turn it into a new explicit edit. The protection requires an updated writer and Hub. An older writer sends ordinary edits.

Why: Cmd+Z undoing what someone did on another device would surprise the person; undoing what an agent just did here is often the point.

<a id="devices"></a>

## Every change says who made it, and on which device

Each device has a lasting id and a name a person recognises ("MacBook-Pro", "Chrome · macOS"), kept in the MOGA home (`ops/device.ts`). Every commit in the version history records it beside its author. A copy sends, with each message, the commits it covers (author, operation, message) and its device. Each other copy records the change as one commit with that same author, operation and message, marked as synced and naming the device, so the history on every device says "the agent did this, on the Studio iMac", not "sync did this". A message covering commits by different authors keeps each commit's message and is recorded as one sync commit.

Why: with one project open on several computers, "who changed this" is half an answer without "where". Undo per copy (#553) will use it too: a copy undoes only commits made on its own device.

<a id="local-agents"></a>

## On a computer: the app is the one copy, and hears every process

On a computer, the app (`moga serve`) is the project's one copy in the room; a CLI command and an agent's MCP server only edit the files, as they always have. The app watches the project folder, so an edit from any process, an editor or `git checkout` included, is sent like the app's own. `live_sync` run from the command line only changes the setting (in the MOGA home), and the app picks it up within seconds. Two processes never both talk to the room for one folder.

What the room and the app last agreed on is kept in the MOGA home (`sync/<room>.json`), so an edit made while the app was closed, by an agent or by hand, is found by comparing the files with it when the app opens, and sent on top of what other copies changed meanwhile.

<a id="media"></a>

In the browser an open copy pauses writes when the account changes. The original account can resume. A failed OPFS flush keeps pending writes in memory for a retry when the tab becomes active. Closing the tab before storage recovers can still lose those writes. See `formal/opfs/TabRecovery.tla`.

## Media: the index syncs at once, the bytes follow

A media file is two things: its entry in the media index (`library/media.json`: id, path, bytes, hash, what a person said about it) and its bytes. Elements name a file by its id (`media:<id>`), never its path. The entry syncs through the room like any document, per property, at once; the bytes go through the cloud save's 32 MB chunks in R2 (`hub/projects.ts`, `ops/cloud.ts`), addressed by their hash, never through the socket.

- Adding a file sends its entry at once, with what was measured from it (type, duration, size, frame rate) and `upload: { device, state }`, so every copy lays out the timeline and shows a placeholder while the bytes are on their way. Edits that use the file (an agent's, a trim, a rename) sync at once too; they never wait for the upload.
- Progress (`上传中 45%`, `下载中`) goes through the room as a passing message, not stored, at most every 2 seconds.
- When the upload is whole the entry says so (`upload` removed, `hash` set); then other copies can fetch it.
- The desktop app downloads every file at once, so the project folder is whole for the CLI, agents and export. The browser downloads a file when it plays or exports it, and keeps it (browser storage is small). Both go through `media-later.ts` and `download.ts`: the file is listed as coming, downloads resumed and checked against its hash, written beside its place and moved in whole, and `media_state` says where it stands. A project opened by a download (one's own cloud project, a Hub package, a public link) opens with its documents and lists its large media as coming (`media-later.ts`); until one is in, a cloud save names it and live sync reads it as the cloud has it (its hash and chunks), never as removed, and a newer version or a removal from the room takes it off the list, so the old download is not written.
- An upload or download cut off resumes at the next chunk, after a lost connection or a restart.
- A file deleted anywhere goes to MOGA's trash on each copy (`ops/trash.ts`), and is kept 30 days in the cloud outside the quota, since the history may still use it.
- The quota is the space's, as its [plan](hub.md#plans) gives; a full space says so where the person added the file, on every copy. A plan also caps how many devices edit a project at once.

**Built so far** (#554, #555). The room keeps a media file as where its bytes are, `{ $bytes: { size, sha256, chunks } }` (`core/sync-patch.ts`), replaced whole, never patched; the media index (`library/*.json`, `descriptions.json`) syncs as a document. A copy uploads a changed file's missing chunks first (`cloud.uploadFile`, so a cut upload resumes at the next chunk), passing its progress (and its device's name) to the other copies, and only then sends the file's change, so no copy ever hears of bytes it cannot fetch. The documents changed with it go ahead without waiting for the upload, so an edit never waits on a large file: meanwhile another copy names the file and shows it coming, "MacBook 上传中 n%" (`media_state`: coming, with uploading), then 下载中 n% while it fetches it. Another copy fetches the chunks (`cloud.fetchBytes`, resumed per chunk and checked whole), writes them beside the file and moves them in whole, then records the change; until then reading the file answers the room's pointer, so a file not yet here is never taken for one removed here, and that list outlives a restart. The Hub keeps what a room's files point at in the owner's space (`r:<project>`, `hub/space.ts`; `room_chunks`, migration 0013, before): counted in the owner's space, readable by the owner, and when no file points at a chunk any more, kept 30 days outside the quota, then swept. A full space refuses the upload; the copy says so on the rail's cloud and in its panel, and tries again on its own. The web version, whose storage is small, sends its own media up but leaves another copy's in the cloud (a lazy copy: reading such a file answers the room's pointer, so it is never taken for deleted) and brings a file when the preview, a file's tab or an export asks for it (`fetch_media` with its path; recording no commit, since the project did not change). _Not yet_: MOGA's trash for a file deleted by another copy (it is removed; the cloud keeps it 30 days).

<a id="media-cases"></a>

### Media: every case

A adds a 10 GB video and keeps working; B is another copy.

| #   | What happens                                                      | What each copy does                                                                                                                                            |
| --- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | A adds the file                                                   | A: the file is in, the upload starts. B: the entry arrives at once with its duration and size; the library and the timeline show a placeholder, `A 上传中 n%`. |
| 2   | A (or A's agent) edits with it: places it, trims it, keyframes it | The edits sync at once. B shows the element as a placeholder of the right length (the preview's `waits`).                                                      |
| 3   | B edits with it before having it                                  | Allowed: edits are documents. What needs the bytes on B (look, render, export, a waveform) waits for the download or says the file is still coming.            |
| 4   | A or B renames or moves it (`move_media`)                         | Only the entry's path changes. A copy that has the bytes moves its file; one that does not changes nothing else. References hold (by id).                      |
| 5   | A or B sets what it is (use, loop, credit)                        | The entry's `info`, per property; no bytes move.                                                                                                               |
| 6   | A deletes it before the upload ends (or undoes adding it)         | The upload stops, A keeps the bytes in its trash; the entry goes; on B the placeholder goes and elements that used it show it missing.                         |
| 7   | B deletes it while A still uploads                                | The deletion reaches A: its upload stops and its file goes to MOGA's trash. Last change wins, as for any property.                                             |
| 8   | A replaces its bytes (same id, a new export)                      | A new hash: A uploads it; B keeps showing the old file until the new one is whole, then swaps it in one move.                                                  |
| 9   | A goes offline or quits mid-upload                                | The entry says the upload is paused, with A's name: `只在 A 上`. A resumes from the next chunk when back.                                                      |
| 10  | A never comes back                                                | The entry stays `只在 A 上`; B can remove it or ask A. Nothing else waits for it.                                                                              |
| 11  | B is a browser                                                    | Downloads it only when it plays or exports it, then keeps it.                                                                                                  |
| 12  | A and B add the same file (same hash)                             | Two entries, one set of bytes: the second upload finds the chunks already there and sends nothing.                                                             |
| 13  | A and B add different files at the same path                      | The copy whose entry reached the room second renames its own file (`clip-2.mp4`) and syncs the rename. Ids differ, so no reference is confused.                |
| 14  | The space is full                                                 | Refused before the first chunk ([below](#media-quota)); every copy shows `只在 A 上 · 空间不足`, others look at its proxy; A keeps its file.                   |
| 15  | A download is corrupt                                             | The hash does not match: it is not moved into place and is fetched again.                                                                                      |
| 16  | An element names a file whose entry is gone                       | Shown as missing (`media_state` `missing`), as today; the history can bring the entry back within 30 days.                                                     |

<a id="media-states"></a>

### Media ids

A file brought in gets an id from its name (`media:logo`, `ops/media-ids.ts`), and `library/media.json` merges per property. A copy only sees its own table when it names a file, so two copies that bring in different files with the same name before either hears of the other's would both take `logo`, the room would keep one of the two keys, and whatever one copy wrote about its own file would show the other's. In a project with other copies (a room, or a live copy running) a new id therefore carries the start of the file's hash, `logo-04af`, which no other file's id can carry; a project of this computer alone keeps the plain stem. Ids already given stay as they are. `formal/media-ids/MediaIds.tla` (`pnpm verify:media-ids`) checks that each copy's notes still name the file they were written about once both copies have everything (`ChipKeepsFile`); with stem-only ids it breaks.

### Media: two state machines, each a closed set

A media file's state is two machines that move independently, each a fixed set of states with only the steps below. In code each is a table of state and event to next state (as `ops/media-state.ts` already is, no state machine library); an event a state has no row for is refused and logged, and a test walks every pair.

- **The cloud copy**, decided by the room and kept on the index entry, the same on every copy: 上传中 ⇄ 上传暂停 (A offline) → 已在云端 → 已删除 → 已清除 (30 days). Replacing the bytes goes back to 上传中 with the new hash and keeps the old version's bytes 30 days. Restoring goes back to where it was. Deleting stops the upload, and A keeps the bytes in its trash.
- **This device's copy**, each copy's own, never synced: 没有 → 下载中 ⇄ 暂停 (offline, no space) → 就绪. A new version turns 就绪 into 过期 and stops a download of the old one. A finished download is put in place only if its hash is the version this copy knows of.

What a person sees comes from the two: 就绪, A 上传中 n%, 等 A 上线, 下载中 n%, 空间不足, 已删除 (可恢复), 出错可重试.

Checked with TLA+ (`docs/models/media-sync/`): B never shows a version other than the one the project names, and until 30 days after a delete the cloud or A still has the bytes. Throwing bytes away as soon as nothing names them, or showing a finished download without checking its version, breaks both.

<a id="media-quota"></a>

### Media: a full space, large files and the browser

Decided 2026-12-07. A file that does not fit in the space is a state every copy names, not a gap: its entry says the bytes are only on A and why, and other copies look at a proxy meanwhile. Checked with TLA+ (`formal/media/`, `pnpm verify:media`; the design in [a doc with the comparison and the UI table](https://claude.ai/artifact/VpoteVficV9WWNDoJS3uRA)).

What was wrong before: the documents went ahead and the bytes stayed behind, refused with 413 and retried every 30 seconds for ever, while other copies showed the file as missing with no reason. A chunk counted only once the room linked it and the room linked without a limit, so one upload of any size went past the quota. The daily sweep could take the first chunks of an upload still sending its last ones, and the room then linked only the chunks it found. The web version held every media file in memory (memfs, a data URL for the preview, a second copy for mediabunny).

- **Reserve, then send.** Before its first chunk a copy reserves the version's size (less the chunks the Hub has) in the space; reservations count in the quota with linked bytes. One that does not fit is refused at once with `{ used, quota, need }`, no chunk sent. A chunk is taken only under its uploader's reservation. A reservation lapses after a day without a chunk; the copy reserves again when back and sends only what the Hub lacks.
- **A refusal is written on the entry.** `upload: { device, state: "over-quota", need }` goes into the file's index entry and syncs like any property, so every copy shows `只在 A 上 · 空间不足`. The copy reserves again when the quota changes and every 30 seconds; once it fits the entry says uploading again. A person may also keep a file off the cloud (`state: "kept"`): the same state, another reason, no retries.
- **No link to bytes the cloud lacks.** A reservation holds its chunks in the space before they arrive, so the daily sweep (which deletes only chunks no space holds) leaves an upload in progress alone however long it takes.
- **Proxies.** The desktop makes a 720p H.264 proxy (about 2.5 Mbps) of a video over 100 MB and uploads it apart from the original, in its own allowance (a tenth of the plan's space; 100 MB on Free), so the proxy goes up even when the original cannot. A device without the original previews from the proxy; renders, exports and an agent's final look read only the original, and say where it is when it is not here. Proxies are not project files and are not in the history.
- **A copy is dropped only when the cloud has it whole.** The browser's cache (least recently used, within half of `navigator.storage.estimate()`, after asking `persist()`) and a desktop's "free up space" drop a copy only while every chunk of the version the room names is in the cloud and linked. A file only here is never dropped; on the web it is listed as `只在这个浏览器里` until it is up.
- **The web version reads media from browser storage, not memory.** Bytes stay in OPFS; the service worker answers `/media/` with byte ranges from the stored `File`; mediabunny reads a `BlobSource`; the preview names files by URL, never as data: URLs.
- **A desktop loads only what is near the playhead, and keeps its caches within a budget** (as After Effects, Premiere and WeftCut do). A video layer plays from the clip's own bytes, fetched by range a few MB at a time and decoded a few frames ahead (`runtime/footage.ts`); paused or scrubbed it shows stills made a second at a time (`ops/references.ts`). Those stills (`out/footage/`) are a cache: they keep within a tenth of the disk, 4 to 64 GiB (`ops/footage-cache.ts`, `MOGA_FOOTAGE_CACHE_MB`), the clip used longest ago going first, never one asked for in the last 5 minutes, and are made again when asked for. A sound is decoded once by the stage server into 48 kHz stereo float samples kept in the same budget (`ops/sound-conform.ts`, `/sound`), and the stage, or the app it hands its sounds to, plays it as it reads it, a 2-second window at a time scheduled on the sample after the last (`runtime/sound-stream.ts`): an hour of sound is 1.4 GB decoded, of which the page holds a few seconds. The web version, which has no ffmpeg, still decodes a sound whole. A clip taller than 720p, or in a codec the page cannot decode in hardware (ProRes, VP9 in a .mov), plays from a proxy (`ops/proxy.ts`): at most 720p, H.264 with a key frame every half second and no B-frames, every frame of the clip at its own time (a proxy with any other count of frames is not used), kept in the same budget and made the first time the stage asks to play the clip. Only the stage's decoder reads it, while playing or scrubbing (`/footage?…&proxy`; `stage.html?proxy=off` plays the clip itself); paused stills, renders and exports read the clip. The web version hands the preview's stage frame each media file once per page, as a data URL the frame turns into a `blob:` URL it reuses (`runtime/host.ts`, `files`), instead of inlining every file into each load; a stamp (size and mtime) says when a file must be handed again. Its decoder reads a file by range from the project (`web/src/media.ts`, mediabunny's `CustomSource`) rather than copying the whole file first.

Two machines, each a table (`ops/media-machine.ts`, each a table run by `machine()` in `core/machine.ts`, which throws on a move with no row, as `LINK` in `ops/live-link.ts`): the cloud copy (`local`, `uploading`, `paused`, `over-quota`, `in-cloud`, `deleted`, `purged`) on the entry, and this device's copy (`none`, `downloading`, `paused`, `failed`, `ready`, `proxy`, `stale`), its own. What a person sees is one answer per pair (`shown`): bytes only on another device show as `elsewhere`, "only on A" with why; `missing` is left for a file nothing knows the bytes of.

**Built so far**: the model; the reservation (`POST /v1/projects/<id>/reserve` before `uploadFile`, op `reserve` in `hub/space.ts` kept as scope `u:<project>:<sha256>`, `holds` letting its chunks in when the space is full, `settle` when the room links the file, lapsed by the daily cron after `RESERVE_MS`; a reserved chunk gets its D1 row at size 0 so the sweep leaves it and `chunks/missing` still lists it). Then, in order: the two tables and the refusal on the entry; the web version's media from browser storage; proxies.

Checked: the space never keeps more than its quota (reservations included), the room never names bytes the cloud lacks, a refused upload always says why, the file can always be got back (A has it or the cloud has all of it), no export reads a proxy, and once there is room the file reaches the cloud and B. Each guard turned off breaks one of them (`formal/media/check.mjs`).

<a id="delete"></a>

## Deleting a cloud project while it is open

Deleting a cloud project (`cloud_delete`, the rail's cloud panel) is a state machine on the Hub, `live → deleting → gone` (`hub/project-life.ts`), and every step of it is safe to run again:

1. **Mark the room's record, in its turn.** The project's record in its room ([project rooms](hub.md#project-rooms), `hub/room-meta.ts`) says `deleting`, after the message already under way (`Room.turn`: one that read the project as live ends first). From then a room's hello is refused, a save is refused, a room's change links no media under it (`keepRoomBytes` is asked only for a live record), and its public link opens nothing. The room sets its alarm.
2. **Hide it in its spaces' lists.** It is no longer listed or counted against the plan's limit ([project lists](hub.md#project-lists)).
3. **Purge the room, in its turn.** The Hub posts `/purge` to the room's Durable Object, which tells every copy `{ t: 'error', code: 'deleted' }`, closes its socket (4410) and empties its storage (`deleteAll`) all but the record. A socket that comes later to a deleted project's room hears the same, and whatever the room still held is emptied again; nobody joins it, so no one takes over what is left of it.
4. **Let go of its spaces at once.** `r:<project>` and its snapshots' scopes are unlinked with `drop` (not kept 30 days) in every space that may hold them (the record's owner, and any a move cut off half way names), and its uploads' reservations (`u:<project>:*`, [media quota](#media-quota)) are released (op `release`, whether or not the room linked them), so its bytes leave the quota now and the sweep takes the chunks nothing else holds an hour later. `reserve` answers 410 for a project being deleted, and one that raced the mark is released again as it lands; a chunk sent for a released reservation is no longer `holds`, so `putChunk` takes it only if the space has room of its own.
5. **Mark the room's record gone.** It stays: a room whose project is gone refuses everyone however long after.
6. **Drop it from its spaces' lists.**

Deleting it again, or the room's alarm (`Room.alarm`, 10 minutes after step 1, again an hour later should it fail), carries on one that stopped half way (`hub/project-delete.ts`); no cron has to find it. A copy told `deleted` keeps its folder as a project of its own computer: it forgets the room and its binding (`ops/live-sync.ts` leftCloud), clears each media file's `upload` entry (over quota or kept off a cloud it no longer has), joins no more, and the app says so once.

<a id="project-link"></a>

### A folder's link to the cloud is one state machine

Each project folder is in one of six states (`ops/project-link.ts`, table `PROJECT_LINK`): `local`, `joining` (turning sync on: the first save and the join), `live`, `viewing` (opened from a public link), `leaving` (its cloud project being deleted from this computer) and `left` (its room said it was deleted, here or on another computer). `local`, `live` and `viewing` are what the folder's files already say (`roomOf`); `leaving` and `left` are kept in the MOGA home (`sync/links.json`), so a restart in the middle of either still knows. A folder `left` joins no room again and the app says so once, across restarts, until `live_sync_seen` makes it `local`; a viewer that is `left` drops its link and is a project of its own. `cloud_delete` moves every folder here that syncs the project to `leaving` while the Hub deletes it, then `local`; when the Hub refuses, they are `live` again, and one cut off (`leaving` more than 10 minutes) is `live` again too, so deleting again carries the Hub's deletion on. Turning sync on makes a new cloud project only when none of the person's has the folder's name, or when asked for one (`fresh`, which the Studio's button passes): a folder that lost its binding, or a copy of a cloud project, would otherwise make a second one of the same name, and one the Hub cannot list makes none; it is joined instead (`room`) or opened (`cloud_open`). A cloud project opens in the folder its binding file names, and only a folder's own binding file (`cloud/<folder id>.json`) counts, never a stale one left for the same folder. A failed first save leaves `joining` for `local`, and a cloud project that turn-on made is deleted with it (or, offline, kept in `sync/unmade.json` and deleted once the Hub answers, `deleteUnmade` in `keepLive`; only the Hub's own answer lets it go, deleted or its 404 status for one already gone, never an error's words, since an offline error names the Hub's address), so a failed join leaves nothing in the cloud. Deleting from here forgets what the folder agreed with its room only once the Hub deleted it, so a refusal (or a cut-off) back to `live` still knows which edits the room lacks and sends them. A folder's first `cloud_save` (新建工程 in the cloud) makes it a cloud project in one operation, so it reads as `live` without passing through `joining`; that save joins its room at once in the host (`resumeLiveSync`), because a browser tab has no `keepLive` tick to find it later and the rail would say offline until a reload. `formal/project-link` (`pnpm verify:project-link`) checks all three: without the cleanup a cloud project nobody links to stays for good; letting the pending deletion go after a try that never reached the Hub leaves one too (`NoAnswer`); forgetting what was agreed when deleting starts loses an edit; a save that does not join its room leaves a tab's cloud project out of its room for good (`Web`), which the desktop's tick covers (`Desktop`).

Whether a project may change is said in one place, `readOnlyWhy` (`ops/live-sync.ts`), which `agent/claims.ts` and every mutating operation go by: a public link's view changes nothing; a device its room made a reader changes nothing either, notes included, whether it is past its plan's devices or its project belongs to an organization that may not edit now (unpaid or suspended: `devicesOf` is 0, and the room says `READ_ONLY_ORG`, not a device limit); a folder that is `local`, `leaving` or `left` may change, its edits staying on this computer. A reader edits again by itself when a device closes the project, or at the room's next look at the plan (an organization paid again).

A file coming in has a machine of its own, its import job (`studio/features/import-job.ts`, table `JOB`): waiting, then sending, downloading (and retrying) or saving, then done; failed keeps it with a retry, and cancelled stops it. A job that is done or cancelled hears nothing more, so a download's late "done" or a progress tick after a stop never moves it back.

Why in this order: each guard closes a case the model finds without it (`formal/delete`, `pnpm verify:delete`). Without the room's mark, a copy joins again after the purge and links a file after the space let go, or is still in the room when the row goes; without the turn, a message that read the project before the purge links its file after the unlink (the quota it returned is charged again, to a project nobody can delete); without the fence, a hello to the deleted project's room takes it over and fills its storage again; without the purge, the copies stay connected and the Durable Object keeps the project for good; and emptying the record with the rest lets a save that read the project live before the deletion write it live again, so a copy joins a project whose row is gone.

<a id="chats"></a>

## Chats sync, and each chat has a home device

Chats are part of the document and sync from the first phase of chats. Each chat records its **home device**, where its turns run:

- A chat on Claude Code or Codex (the person's own CLI and subscription) runs on the computer that started it, since the engine's session it resumes lives on that computer (`~/.claude`, the Codex thread). Any other copy can read the chat and send a message: the room passes it to the home device, which runs the turn.
- A chat on an API engine (DeepSeek and others) keeps no state outside the chat, so a turn runs on the copy the message was sent from; any online copy can carry on the chat.
- API keys stay on each device and are never synced. A copy without a key asks for one, or passes the message to a copy that has one.
- When the home device is offline, a message waits ("电脑离线，上线后执行"), and the person can carry on here with an API engine instead (switching engine from the chat's messages, as `agent/chat.ts` already does).
- A chat runs one turn at a time. Messages sent from several copies wait in the order the room received them, shown as waiting everywhere.
- A turn's text and tool calls stream through the room to every copy as they come, and are not stored as they stream. When the turn ends, its messages are written to `chats/<id>.json` as one change. A copy that reconnects mid-turn picks up the stream where it is.

**Built so far** (#556, #557, #558): `chats/<id>.json` syncs as a document, its messages merged by id, and is held back while a turn runs in it on this computer (`agent/working.ts` tells live sync), so a turn reaches the other copies as one change when it ends; meanwhile its reply goes out as it grows, at most once a second, passed on by the room and not kept. Each new chat records its home device (`home`). A message to a Claude Code or Codex chat whose home is another device (`chat_send`) becomes an _ask_: the room keeps it until that device, joined, has run it (in the room's order, one at a time; `moga serve` runs it with `chat_send`), and every copy shows it waiting (`get_chat`), with "电脑离线，上线后执行" while the home device is not there. The home device says it is done only once the turn is in the room, so the conversation is there when the wait ends. A message sent here with an API engine runs here, with this device's key (keys stay in the MOGA home, never in a project); what this copy had asked the home device and still waits is taken back and carried into it. An API conversation's context (`chats/<id>.context`) stays where its turns ran. The open chat in the Studio follows another copy's turn as it grows (the event stream says the chat changed; the Studio reads it again with the turn so far), and stopping a turn from any copy stops it on its home device (the room passes `stop` on).

<a id="kinds"></a>

The room keeps a request until it is withdrawn or completed. A reconnect rebuilds pending requests from the room. A read-only home waits for edit access. A cancellation can discard a queued request, but cannot recall a tool that already ran. If delivery is uncertain, inspect the conversation and resulting versions before asking again. This protocol does not elect another home after a crash. See `formal/agent/Handoff.tla` and `formal/access/InFlight.tla`.

**A request runs once across a crash or a handoff, and its access is checked again before it acts** (#2045, `formal/agent/Takeover.tla`). The home device _takes_ an ask before it runs it (`take`); the room answers with a lease under a new epoch (`taken`), keeps it in the sealed queue (`hub/room-asks.ts`: `state` waiting, taken or unknown; `taken {copy, device, proc, epoch, at}`) and tells every copy the ask's state. From then on:

- Every change of the run's that the home sends carries the lease (`lease {ask, epoch}`); the room applies it only while that lease is current, else answers `fenced` and applies none of it (its number fenced too). The run's `done` names its epoch and is taken only from the holder. A run's changes are the files it wrote. A commit is the run's when a turn that answered the run's message made it (its `author.by` names the ask's chat and one of the replies after the ask's message there); any other is someone else's: the person in the Studio or an editor (`outside`), another conversation, with its operations or its own file tools (`files`), an outside agent, or a turn of the person's own in the ask's chat. An ask to an orchestrator's chat covers the orchestrator's own turn only: the assignments it hands out run in chats of their own (`parent`), go on after its turn and the ask's `done`, and so are outside the lease; their commits name their own chat and count as anyone else's: theirs, unless the orchestrator's own turn also changed the file (then the file is the run's, as below), and their tools have no gate. A file whose last commit is someone else's, that nothing changed since, and that the run did not change since it started, is theirs (`history` says whose, `LiveSyncOptions.theirs`): sent first and outside the lease, and never set aside. Anything else that changed during the run counts as the run's: an edit no commit recorded yet (the agent's own file tools before its turn records them), and a file both the run and someone else changed, whichever came first. When such a file is set aside, what is written back is the room's version with the other edits to it since the run started applied over it (`LiveSyncOptions.persons`), and the file as the run left it is kept in `.moga/fenced/<ask>/`. In a JSON or TSX tree, a field both changed takes the person's value, whichever of them set it last; the run's value is only in `.moga/fenced/<ask>/`. A value the person set whole holds whatever was in it, so one set after the run changed it would carry the run's edit to the room as the person's: a text file (a component's source, `TASTE.md`, `fonts/fonts.css`, a package's text), a media file, a list without ids, or anything else set at once. Such a value is never written back; the room's stays in its place, and the file as the person last recorded it is kept beside the run's, in `.moga/fenced/<ask>/person/` (the conversation's note lists it as `kept.person`), for the person to take what they want from it. A whole value the person set before the run changed it holds nothing of the run's and is written back. Edits of the person's made before the run started and not yet in the room when the run is set aside are not written back over a file both changed: the room's version replaces them there, and they are only in the copy the run left in `.moga/fenced/<ask>/` and in the history. One edit of the run's own file tools that a person's operation recorded first (as `outside`) is taken for the person's: history cannot tell them apart. While a run that lost its lease is still going, the person's edits keep syncing; only the run's wait to be set aside. The commits a change carries are those that touched its files.
- A network drop is never a refusal. A tool's check that cannot reach the room waits for this copy to join again and is sent again then, up to 30 seconds; past that, that tool is refused as unreached (the turn stops with that error) but the lease stays, and what the run wrote goes to the room under it once back, where it applies if the lease is still current. A membership service that cannot answer makes the room say `retry` (the copy joins again and asks again), not refuse.
- Before each tool of the turn that answers the ask's message (`agent/turn.ts` gate, the API loop and Claude Code's `PreToolUse`; a turn of the person's own in the same chat, before the ask's or after its turn ended, has no gate, nor has an orchestrator's assignment), the home asks the room `check {id, epoch}`: in one turn the room checks the lease, that the asker is still a member and its copy edits, and that the home copy edits. An answer is reused for a few tools within 20 seconds of the same lease. A refusal stops the turn; what the turn still writes is kept aside on the home under `.moga/fenced/<ask>/`, its files go back to the room's, and the conversation records that the request ran, the commits that landed, and that the rest was not written, with why: `ask/revoked` (the asker may no longer edit), `ask/cancelled` (cancelled or withdrawn), `ask/taken_over` (another lease), `ask/given_up` (given up on while it ran) or `ask/home_read` (the home may no longer edit). The same happens when the asker is removed or a person cancels the taken ask (`done` with no epoch). `.moga/` stays on the computer: neither live sync nor a cloud save carries it.
- The sender takes back only an untaken ask. A taken one never goes back to waiting by itself while anything may have happened under it: when the holder's device says hello as a new process (`proc`, new each start), a person gives up on a silent holder (`giveup`), or the lease runs out with its holder away (30 minutes counted from when the holder's device left the room, never from the take, so a run longer than that keeps its lease through a brief drop; looked at with every message the room receives, hellos and the Hub's own edits for a person (`/apply`) included, each against the devices with a socket in the room: the room keeps no alarm for it; a socket the room closes as silent too long counts its device away from its close, as any close does, and a holder the room does not see with no time away noted, as after the room started again without that close, is away from the next message on), the ask's outcome is **unknown** if a tool was checked or a change landed under the lease, and waiting again if nothing was. An unknown ask is never run again by itself: the Studio shows "无法确认是否已执行" with the commits under the lease; `chat_send` to that chat answers `ask/unknown` until it is called with `confirm: <ask id>` (the room puts it back to waiting, confirmed), and `stop_chat` gives it up; either answers `ask/offline` while this copy is cut off from the room, and changes nothing. `get_chat` says `{ waiting, state: "unknown", commits }`. `stop_chat` on an ask a silent holder took before anything was done under it cancels it (the room puts it back to waiting, then the sender's `done` drops it). Every copy hears when an ask's home device leaves the room or comes back, so "电脑离线" is current without rejoining.
- The ask's id is the person's message's id in the conversation (`chat_send` `message`): a home whose conversation already answered that message (a finished reply) runs no turn for it again, and the asks it ran to their end are kept with its copy record (`ran`), so a restarted process never runs them again. A message a stopped process left without a finished reply (its reply still running, failed, or never started: the lease lapsed to waiting because nothing was done under it) runs again under its id, the old one kept as `<id>-was<n>`. A run a person confirmed is a message of its own, `<ask id>-r<n>`, so it is never taken for the first one already answered. An ask queued behind a turn running in the chat is done only once its own turn ended.
- A room from before leases sends its asks without a state: the home runs them as before (no take, no fence) and its status says `asks: "unleased"`. An old home never takes, so its asks stay waiting and are done as before.

Codex turns are checked before they start and fenced at the room, but their tools are not gated one by one (Codex runs MOGA's tools in its own process).

## What syncs and how it merges: one table

New persisted project data ships with live sync and private cloud save coverage. In `test/sync-coverage.test.ts`, classify every operation marked `mutates` or `writes` and give each live rule a representative path. The fast suite checks those paths against both live scanners and a real manifest. The two-copy random test checks real writes against an independent scan. A declaration alone cannot detect an unmarked writer or exercise every argument. Add a two-copy regression for the actual feature. Confirm that the receiving copy can use its files, including after a reconnect and deletion.

The Hub must understand `projectSources` before clients send new sources. Clients lacking support can still join compatible projects. Deploy the Hub first. A bound save can supply missing legacy sources once per source group. Keep the group's marker after deletion. An older room may hold a component image as lossy text. Only a copy retaining the original bytes can repair it. Plugin execution and arbitrary files outside the supported paths have no new live support here.

Every file a project keeps is in one table (`ops/sync-kinds.ts`): its path pattern, how it is read, how two copies' changes to it merge, and what happens after a change lands. A new kind of file is one more row; a test walks a project and fails on any file no row names, so a feature cannot add a file that silently never syncs (a row may say `local`: renders, caches, the lock).

| Files                                                       | Read as                 | Merge                                                              |
| ----------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------ |
| `moga.json`, `compositions/`, `assets/`, `locales/`         | JSON                    | per property; arrays of objects with an `id` by id                 |
| TSX compositions                                            | TSX tree                | per property and element id                                        |
| `*.tokens.json`                                             | JSON                    | per property                                                       |
| Package text, including JSON, and layer presets             | text                    | whole file, preserving source formatting                           |
| `tool-panel.json`, page data in JSON                        | JSON                    | per property                                                       |
| `fonts/fonts.css`, `styles/<name>/STYLE.md`, page sources   | text                    | whole file                                                         |
| Project fonts and pictures or fonts in components and pages | content-addressed       | chunks, replaced by hash                                           |
| Package pictures and fonts                                  | content-addressed       | chunks, replaced by hash                                           |
| `TASTE.md`, `components/` source                            | text                    | the whole file, last change wins (a merge of lines can come later) |
| `library/media.json` and the rest of the library's filing   | JSON                    | per property, keyed by id; after a change, media transfers (above) |
| `history/`                                                  | local to each live copy | included in a full private cloud save                              |
| `chats/`                                                    | JSON                    | per property, messages by id (#556)                                |
| `media/` bytes                                              | content-addressed       | not merged: replaced whole by hash (above)                         |
| `out/`, `.build/`, `history/lock`                           | local                   | never synced                                                       |

Files at the project root go through the same rules as files inside the folders that
the live scanner visits. A source package under `packages/@scope/name/` uses the file
types accepted by the package importer. The live copy preserves source bytes because
even reformatting a package's JSON changes its hash. Verify a receiving copy with a
composition that imports the package. Equal revision numbers alone cannot detect a
file missing from the scan.

The merge itself is one module (`core/sync-patch.ts`); the room and every copy run the same code, so they cannot disagree on a result.

<a id="atomic"></a>

## Atomic: one operation is one revision, and locks stay on one computer

- **On one computer**, every write to a project goes through the project's lock (`history.exclusiveDir`, made to check its holder in #559). Live sync takes the same lock: it reads what an operation changed only after the operation let go of it, so it never reads a half-written file, and it writes what the room sent under it, as one commit in the history authored by the copy it came from, so a local operation never sees half of a remote change and the history never takes a remote change for an edit made outside MOGA.
- **One operation, one message**: a copy sends an operation's changes when the operation ends, all in one message, not on a timer that could split it or join it to the next. The room applies a message as one revision, so no other copy's change lands in the middle of it.
- **A crash, a full disk or a power cut leaves each file whole and its change recorded or undone** (_changed 2026-12-19_, #2046). An operation writes each file beside its place (`ops/write-atomic.ts`, assets, compositions in JSON and locales too: `ops/project.ts` writeJSON), history keeps the new body in its store before the file is replaced (`beforeReplace`, `history.around`), the new body is fsync'd before the rename, the files a commit names and their folders (every folder above a file it adds, up to the project's) are fsync'd before the commit (`ops/history-flush.ts`), and the file an operation replaces is kept aside as a hard link until its commit lands (`ops/history-aside.ts`). An operation that fails at any write, or whose commit fails, puts back what it wrote by renaming those back (no new space on a full disk; in memory where there are no hard links), and its line is cut off the log only when nothing another process appended follows it, so an operation that answers an error changed nothing. Inside an operation a rename Windows keeps refusing fails it rather than writing in place. Temporary files carry MOGA's marker (`<file>.moga-<pid>-<random>.tmp`, `core/atomic-temp.ts`): only those are kept out of sync and history and swept, once their process is gone, so a person's own `.tmp` file is never touched. A lock whose process is no longer running on this computer is taken at once; the lock names its computer, and another computer's (a shared folder) waits for its beat. A MOGA home that cannot save its id names no computer, so its lock is judged by host name and process; a lock under another id is another computer's whatever its host name, and waits ten minutes after its beat stops. The id is the MOGA home's, so that includes a lock another MOGA home on the same computer left when its process died (another OS user, `MOGA_HOME` set, a home made anew): it waits the ten minutes rather than 30 seconds, as by host name and process it cannot be told from another computer of the same name, whose stalled change must keep its lock. Live sync holds a file that is not whole: a JSON file that does not parse (a new one too), an empty TSX file, or one left with no bytes where it had some, as it holds TSX that does not parse; nothing of it is sent nor written over it until it is whole again, the room's changes meanwhile kept for it, and the status says which and why (`held`, `heldWhy`). Before, half an asset was written in place and sent, an empty TSX went out as every element removed, a failed commit left its change on disk as one made outside MOGA, and a dead process's lock held the next change for 30 seconds. Checked in `formal/sync/CrashWrite.tla` (`CrashWrite.cfg` the code; `CrashInPlace`, `CrashSendHalf`, `CrashNoFlush`, `CrashSendEmpty`, `CrashFailedKept`, `CrashTempNoSync`, `CrashPutBackWrite` the old behaviour) and on the real code with an injected kill, ENOSPC or EIO at each write (`test/crash-recovery.test.ts`). A real power cut is not tested: the test checks that every write a commit names is flushed before it. `CrashWrite.tla` models one file written once; an operation that writes a file twice and has its second rename refused, and a put-back rename refused for a moment, are covered by tests instead (`test/history-atomic.test.ts`: "an operation that writes a file twice, its second rename refused, puts the file back as it was", "a file kept aside goes back though Windows refuses its rename for a moment").
- **Across computers there is no lock.** The room is the one place changes are put in order. A lock held over the network would stop every copy whenever the one holding it went offline.
- **The room answers one message at a time, start to end** (`RoomCore.receive`, `Room.webSocketMessage`). A Durable Object takes the next message while one awaits anything but its own storage; a change that waited on the Hub to count its media's chunks used to get its revision after a later change that had already changed the files, and copies then applied the two in the other order than the room. Checked for every order in a small model (`pnpm verify:sync`, formal/sync/Room.tla) and on the real code with random orders (`test/live-sync-order.test.ts`); [verify-live-sync](../../.agents/skills/verify-live-sync/SKILL.md).
- **An empty list beside a list of items with ids is a list of items with ids** (`core/sync-patch.ts` `diff`): two copies adding the first layer to a new scene both keep theirs, and clearing a list removes the items it had, not one another copy added meanwhile.
- Inside a message, a change to something another copy removed meanwhile is dropped and the rest applies, the same on every copy.
- **Two tabs of one browser** share its storage (OPFS). A tab's mirror of what it wrote runs under a lock every tab of the origin shares (`navigator.locks`), so one tab's operation lands whole before the other's starts; a file another tab wrote since this one last read it is merged, this tab's changes on top, property by property as live sync does (`web/src/tabs.ts`); and each tab takes what the other wrote into memory, under the project's lock, unless it changed the file itself meanwhile. Before, the second tab's mirror wrote its older copy over the first's edit. `test/web-tabs.test.ts`.
- **Undo and redo work out every file first**, then move each into place whole, so a failure part way never leaves a file half written.
- **Several people and several agents**: people of the organization edit one room, someone outside it is turned away, and agents writing one copy under its lock while another device writes all land (test/live-sync-order.test.ts).
- Claims (an assignment owning elements) are read from the chats, so they hold across copies once chats sync (#556).

<a id="inbox"></a>

## Feedback while someone works: who wrote it, and who has read it

A person reviews while an agent edits, on another device or in another tab, and several people and agents may write on one project. Each piece of feedback and each reply says who wrote it (`by`: the side, the account signed in where it was written, the device, and for an agent the program or the MOGA chat), and each reader keeps what they have read in `library/reads.json`, `{ <reader>: { <feedback id>: <time read> } }`, which syncs per property like the rest of the library, so two readers never undo each other's marks and a person's computer and phone agree. A reader is a person's account (this device when not signed in), or an agent's chat, else its program, so a Claude Code session started again still knows what it read. What is new to a reader is every message written by someone else after they last read that feedback; writing on it reads it. Replies carry their own `id`, so the thread is an array live sync merges by id and two copies answering at once both land (replies written before get one from their place and time, the same on every copy). Reading is not a change to the film: no commit.

Delivery is pull, as in WeftCut's tacks (its ADR 0185): `inbox` answers what is new, with whose move it is (`awaiting`), then marks it read (`peek` leaves it; `all` is the past inbox with whole threads; `q` searches through the search index). One thing is pushed: an agent's edit over MCP answers `inbox: n` when n pieces of feedback still being worked on have news for it, so an agent that is editing while the person writes hears of it on its next edit and not only when asked. MCP gives a server no way to start an agent's turn; this is the cheapest signal that reaches a working one, and it costs nothing when there is no news.

Why per reader, not one seen mark: with several people and agents, "an agent read it" does not tell a person whether their colleague has. Why not a blocking wait: it holds the agent's call open and returns as polling. An agent may close feedback an agent opened (a question, a finding); on a person's it says it is fixed and the person decides (`review_note`).

<a id="remote-mcp"></a>

## A cloud agent edits a cloud project: the Hub's remote MCP server

Decided 2026-12-08. An agent with no MOGA on its computer (Claude, ChatGPT, any MCP client) works on a person's cloud projects through `https://hub.trymoga.app/mcp/projects`, signed in as that person. The anonymous `/mcp` (components, tokens, Hub media) stays as it is; the new server is its own address because a client signs in to an MCP server as a whole, and an anonymous one must keep working with no account.

**Signing in is OAuth 2.1 with the Hub as its authorization server** (`hub/oauth.ts`), the person signing in with WorkOS as everywhere else:

- `/.well-known/oauth-protected-resource/mcp/projects` (RFC 9728) names the Hub as the authorization server; `/.well-known/oauth-authorization-server` (RFC 8414) lists its endpoints. An MCP request that needs a person answers 401 with `WWW-Authenticate: Bearer resource_metadata=…`, which starts the client's sign-in. Without a token the server still answers `initialize`, `tools/list` (every tool) and the Hub's public tools (`search_components`, `get_component`, `get_tokens`, `search_media`, `read_spec`, as `/mcp` answers them), and asks to sign in only when a tool reaches a person's projects; a token that signs no one in answers 401 whatever it asks (decided 2026-12-11, so one listing in Claude's and ChatGPT's directories works before sign-in, its auth set to "required when the server asks"; a client that signs in at the first 401 still does).
- A client registers itself (`POST /oauth/register`, RFC 7591) or names itself by a URL whose JSON lists its redirect URIs (Client ID Metadata Documents, MCP 2025-11-25). Registration keeps nothing: the client id is its redirect URIs and name, signed by the Hub (`MCP_OAUTH_SECRET`), so no table grows with every client that registers.
- `/oauth/authorize` checks the redirect URI against the client and sends the person to WorkOS's sign-in with the Hub's own PKCE challenge; what it must remember (the client's request and the Hub's verifier) travels in `state`, sealed with AES-GCM under the same secret. `/oauth/callback` takes WorkOS's code, makes a Hub session for the person exactly as a browser sign-in does, and hands the client a code sealed the same way, bound to its PKCE challenge, its redirect URI and five minutes. `/oauth/token` checks the verifier and answers the session token (`mh_<user>.<secret>`), so every check the Hub already makes of a signed-in person (their spaces, their organizations, their plan) holds for an agent unchanged, and signing out ends it. A code used twice answers the same session (PKCE binds it to the client that asked); _later_: scopes narrower than the whole account, and an access token that expires with a refresh token.
- WorkOS has one redirect URI more to allow: `https://hub.trymoga.app/oauth/callback`.

**Reading needs no copy.** The project's documents are in its room (`/view`) and its media's bytes in R2 by hash, so the Worker answers reads itself: `list_projects` (the person's and their organizations' cloud projects, from `/v1/me/projects`), `open_project` (its compositions, assets, media with their state and the room's revision), `read_file` (one document as the room has it now) and `list_media` (each file's id, type, duration, size, what a person said about it, and whether its bytes are in the cloud). Every tool checks the room's record (`room-meta.ts`) and `may` before reading, as a joining copy does.

**Editing is MOGA's own operations, run by the Hub's Worker on the room's files** (decided 2026-12-08, replacing the first version's hand-off only). The remote server offers what `moga mcp` offers an agent on a computer, by the same names and JSON Schemas with the project's id added: the core operations (`get_composition`, `timeline`, `edit_elements`, `patch_composition`, `new_composition`, `put_composition`, `note`, `lookup`, `search`, `add_code`, `lint`…), `load_tools` and `run` for the rest, and `create_project`, which makes a cloud project as `new_project` makes one. So one agent works the same way on a computer and in a chat. Each call:

1. reads the project as its room has it now (`/view`) and writes it into a folder of its own in a file system in memory (`hub/engine/run.ts`; the bundle swaps `node:fs` for `web/src/node/fs.ts`, as MOGA in the browser does);
2. runs the operation there, as anywhere: its schema, its checks, its lint;
3. sends what it changed, as changes per property, to the room (`POST /apply`, `hub/room-apply.ts`), which applies them as one more copy's change in its turn and sends them to every open copy, so the person watching the project in a browser sees each edit land.

Nothing stays between calls, so there is no machine to keep, wake or pay for. The engine is the operations bundled once more (`hub/engine/build.ts`, 1.8 MB gzipped): each operation's Ajv validator compiled at build time, since a Worker may not compile code at run time, and the tokens, styles and skills the operations read put in the memory file system. Wrangler uploads it as a module of its own that the Worker imports on the first edit (about 0.2 s, once per isolate), so no other request loads it; an operation then takes tens of milliseconds.

What needs a machine is not here: a render, a frame to look at (`look`), a download, a job that outlives the call, media bytes. Those are MOGA's in the browser or the app, and `open_in_moga` answers the project's links ([project links](hub.md#place-links)): the web one opens in any browser, the one built into Claude's and ChatGPT's desktop apps included, signed in as the person, where the project plays, renders and exports. An agent with a computer of its own can still run MOGA there (`npx -y moga-studio mcp`, `hub_sign_in`, `cloud_open`).

Why not a machine per project instead (Cloudflare Containers about $0.05 to $0.08 an hour awake, boat.dev $0.018 an hour with a $20 monthly floor): it would add `look` and `render` for agents with no browser, at weeks of work and a bill per open project; the operations in the Worker cost one request each. Whether a machine comes later for frames depends on how often agents ask for them; the paragraph below is what it must keep.

**Should the Hub ever run MOGA on a machine for an agent: an edit answers ok only once the room applied it, and never "maybe"** (`formal/agent/Agent.tla`, `pnpm verify:agent`, checked now so the design is ready). A machine can be stopped at any moment (idle, a deploy, the provider moving it, Free's session running out), and each start is a new copy with a new id, so the room's fence of a copy's numbers ([reconnect](#reconnect)) never covers what a new start sends. So:

- an edit's answer waits for the room's `applied`, not for the machine's own files;
- an edit whose machine stopped before its answer is settled by the Worker in the room's turn: the room fences that copy's numbers (as a hello does) and says whether the edit landed, so the agent hears ok or "not applied", never "it may have", and a message of the stopped copy still on the wire is ignored when it arrives;
- a machine that starts again takes its documents from the room, never from what its disk kept (only media files, by hash, are reused), so nothing it applied and never sent lands later as a new copy's change.

Checked for every order of calls, sends, arrivals, stops and starts: an edit the agent was told landed is in the room (`Acked`), and one it was told did not land never lands, so trying it again never applies it twice (`Settled`). Answering once the machine's files have it breaks `Acked`; saying "not applied" without the fence, or sending what a kept disk had not sent, breaks `Settled`.

**Directories.** Both use the Hub with different tool lists: streamable HTTP at a stable https URL, OAuth with a person signing in, and every tool with a `title` and `readOnlyHint` or `destructiveHint` (reads say they only read; `run` says it may remove).

- **Claude's** ([submission](https://claude.com/docs/connectors/building/submission)): from the developer portal (claude.ai/directory/manage, any paid Claude plan), choosing MCP connector. It asks for a documentation URL, a privacy policy URL, a support contact, an icon, a name, a one-liner and a description, use cases, the company, how people sign in (the Hub registers Claude dynamically, so no client is entered), data handling, a confirmation that every tool was run as a custom connector, and seven policy acknowledgements. It is listed as a Community connector after an automatic scan; a Verified review asks for a test account by email. `open_in_moga`'s links are the allowed link URIs: `https://app.trymoga.app` and `moga:`.
- **ChatGPT's** ([submission](https://developers.openai.com/apps-sdk/deploy/submission)): a [plugin ZIP](../../integrations/chatgpt/README.md) whose `mcp.json` names `/mcp/chatgpt`, with `extensions["com.openai"].auth` `mixed`, its authorization and token URLs and `client.mode` `dcr` (with `registrationUrl`) or `cimd`, both of which the Hub serves; submitted by an organization owner after individual or business verification. It asks for a website, support, privacy policy and terms of service URLs, a logo, the domain proved by a token at `/.well-known/openai-apps-challenge` (the Hub answers `OPENAI_APPS_CHALLENGE`), a test account with sample data and no MFA, five test cases that should call tools and three that should not, a video walkthrough and release notes.

The [ChatGPT review rules](https://developers.openai.com/plugins/plugin-guidelines) require each operation to be individually visible. The ChatGPT route uses the same list for discovery and calls, excluding `load_tools` and `run`. Edits that can overwrite content carry the destructive hint even when history lets the person undo them. Both routes use the same Hub sign-in and project permissions. Claude keeps `/mcp/projects`.

**Order of work:**

1. Sign-in, reading and the hand-off: OAuth, `list_projects`, `open_project`, `read_file`, `list_media`, `open_in_moga`, with the Hub's anonymous tools alongside. WorkOS allows the Hub's `/oauth/callback`; `MCP_OAUTH_SECRET` is set.
2. Making and editing: `create_project`, the core operations, `load_tools` and `run`, in the Worker on the room's files.
3. Directory listings: privacy policy and terms pages, example prompts, a test account with a sample cloud project, and the two submissions.
4. Only if agents with no browser keep asking to see frames: `look` through a browser on the Hub's side (Cloudflare Browser Rendering), or a machine as checked above.

Enforced by: [an agent signs in, makes and edits a cloud project](../../test/hub-mcp-projects.test.ts).

<a id="e2ee"></a>

## End-to-end encryption: the person chooses, the key stays on their devices

_Decided 2026-12-08 by Vain._ Cloudflare encrypts R2, D1 and the rooms' storage at rest, but with keys it holds for us: anyone who runs MOGA Hub, or reaches its Cloudflare account, reads every project. So a project may be **end-to-end encrypted**: its files go to the Hub sealed with the person's **account key**, which only their devices hold. It is a choice per project, off by default (MOGA keeps the files readable and can help when a person loses a device); an organization may later require it.

- **Keys.** `e2ee_setup` makes the account key (32 random bytes) in the device's MOGA home (`e2ee.json`, mode 600) and shows its **recovery key**, the key itself in Crockford base32 with a two-byte checksum, 55 characters. `e2ee_unlock` puts it on another device. There is no copy on the Hub: losing every device and the recovery key loses the sealed files. The key and the recovery key are the person's alone: their operations are `STUDIO_ONLY` (no agent tool), and the recovery key is named so the log hides it.
- **A project.** `e2ee_project { on: true }` writes `e2ee: { key: <fingerprint>, salt }` in moga.json; the project key is HMAC(account key, salt), so every copy knows which key opens the project and two projects never share a key. moga.json itself is never sealed: it says how the rest is.
- **Chunks** (`ops/seal.ts`). Each piece of a file is AES-256-GCM under its own key, HMAC(project key, the file's sha256 and the piece's index), with a zero nonce: one key only ever seals one plaintext, so the same file in one project seals to the same bytes (sent once, uploads resume) and in another project to other bytes (the Hub cannot tell who holds a known file). A sealed chunk is 16 bytes longer and is named by the sha256 of its sealed bytes, which the Hub checks as for any chunk; it accepts chunks up to `CHUNK + SEALED` and snapshot files whose chunks hold 16 bytes more per chunk. Nothing else on the Hub changed: quotas, reservations, the sweep and Range reads see bytes.
- **What is sealed.** Live sync's media (`hubMedia`, `livePointer`) and every file of a cloud save but moga.json (`cloudSave`, `cloudOpen`, `cloudPull`, `fetchLater`). A pointer does not say whether its chunks are sealed: a copy takes them as they come when they hash to the file's sha256 (sent before the project was sealed) and otherwise opens them, the GCM tag refusing anything else (`openFile`). Turning it on sends media already in the cloud again, sealed; turning it off sends them plain again.
- **A device without the key** never sends a sealed project's files plain: a save refuses, live sync keeps each media file as the room has it, and opening says to enter the recovery key. A public link of a sealed project is refused (its visitors hold no key), and a project package drops `e2ee` (publishing is choosing to show it).
- **Not yet sealed.** The documents in the room (compositions, chats, feedback, the media index) and a file's plain sha256 in its pointer still reach the Hub readable. Sealing them is next: encrypted values under blinded paths, so the room still applies each property in order without reading it, then signatures per device, organization keys shared to members' devices, and a device paired by another instead of by the recovery key.

Enforced by: [keys, chunks, saves and opening on another device](../../test/e2ee.test.ts), [live sync's sealed media](../../test/e2ee-live.test.ts).

<a id="later"></a>

## Later

- **Several people on one project.** The room already applies changes from any number of copies and every change records who made it, so this is permissions (inviting, editing or reading), presence (who is here, what they selected, where an agent is working) and undo per person on top.

<a id="phases"></a>

## Order of work

1. The document live: room, revision, snapshot, join and catch-up, offline replay, undo per copy, turning it on per project, local agents and the file watcher.
2. Media both ways.
3. Chats and home devices.

Enforced by: [changes per property](../../test/sync-patch.test.ts), [two copies and a room](../../test/live-sync.test.ts). Each later phase adds its tests here.
