# Live sync decisions

Status: decided 2026-12-06, not built yet. It replaces [auto sync](hub.md#auto-sync-save-and-take-in-never-merge) once its first phase ships; until then auto sync stays as it is.

A project with live sync on is one document that every copy of it edits at once: the desktop app, the browser, two tabs of one browser, a local agent working through `moga mcp`. A change made in one shows in the others within a fraction of a second, its media follows with a progress bar, and its chats are the same chats everywhere. The person never settles a sync conflict and never sees two copies of a project side by side.

<a id="room"></a>

## One room per project, and the room decides

Each project with live sync on has one Cloudflare Durable Object, its **room**, on the Hub (`hub/room.ts`). Every copy keeps a WebSocket to it. A copy runs an operation as it always does, through `ops/registry.ts` on its own files; what the operation changed is then sent to the room as changes per property (`core/sync-patch.ts`): a property set or removed, a file made or removed, an item of an id-keyed array (a composition's scenes and layers, addressed by their `id`) added, removed or moved. The room applies the changes it receives one message at a time and sends what it applied to every copy. Each message raises the project's **revision** by one; a copy that sees a gap asks for the whole project again. A copy sends one message at a time and waits for the room's answer before the next, so a change is never sent twice and never lands after another copy's later one.

A copy shows its own change at once and does not wait for the room. When the room's order differs, the copy takes the room's result. Two changes to the same property of the same element are decided by the room: the one it receives last wins, and every copy sees that at once. Changes to different elements or different properties never conflict.

Why the room decides and not a CRDT: MOGA's edits are few and coarse. Most come from agents as whole operations, not from dragging a timeline frame by frame, and every operation is already a named, logged commit in the version history. Server order with last-writer-wins per property is what Figma does for the same reason. A CRDT (Yjs, Automerge) would make the document a CRDT structure instead of the JSON that is the truth ([document model](document-model.md)) and buys merging after long offline divergence, which [offline replay](#offline) settles another way.

Why a Durable Object now: [auto sync](hub.md#auto-sync-save-and-take-in-never-merge) rejected a live connection because a plain Worker keeps no long-lived socket. A Durable Object does, and it serializes every change to one project in one place.

Why the room applies changes and does not run operations: an operation reads the project, the MOGA home and the repo's files, and some need a browser, esbuild or `node:vm`; running the registry in a Worker means building the web version's in-memory file system there, compiling every schema ahead of time and leaving those operations out. Changes per property need none of that, and every copy already runs every operation. The room checks who sends a change, not what the change means: a copy is trusted with its owner's project as their own computer is.

<a id="what"></a>

## What syncs

- **Through the room, live:** `moga.json`, compositions, assets, locales, components' source, taste, library filing, the version history, and chats (`chats/<id>.json`).
- **Through the cloud save's chunks, with progress:** media (video, pictures, sound). See [media](#media).
- **Never:** renders and everything under `out/`, the MOGA home, API keys.

<a id="opt-in"></a>

## Turned on per project, or for every project

Live sync is off by default. Turning on a project's cloud save turns on its live sync: it uploads the project once, and that save is the room's first snapshot. A setting of the person's account, also off by default, turns it on for every project: each new project and each project opened starts synced, with no click. A project can still be turned off on its own.

Why both: a person who keeps everything in the cloud should not click for each new project, and one who keeps a client's project off the cloud should not have to give up sync for the rest.

<a id="join"></a>

## Joining: snapshot, then catch up

The room writes a **snapshot** of the document to R2 (the cloud save's chunks) every 200 changes or after 5 idle minutes. It keeps the changes after the newest snapshot to send to a copy that joins; older ones live only in the version history.

A copy that opens the project:

1. Fetches the newest snapshot (revision N), unless it already has N or later.
2. Opens the socket saying "I have N"; the room sends N+1 up to now. Changes broadcast while it was catching up wait behind them.
3. Is live.

A copy that has the project already (the desktop app) shows its own copy at once and catches up behind it; changes the person makes meanwhile wait and are sent once it is live. A new copy with nothing shows "同步中" and is read-only for the second or two the snapshot takes.

<a id="offline"></a>

## Offline: replay, never merge, never two copies

A copy that loses the room keeps editing; its changes queue in order. On reconnect, however long it was away, it catches up and then sends its queue. Each queued change is applied against the room's document as it is now: a property someone else set since is overwritten by this later change, and a change to an element that no longer exists is dropped. The person sees "N 处修改没能应用" when any were dropped; they stay in this copy's history and can be brought back.

Why: replaying operations per property needs no merge of files, so there is never the auto-sync conflict that opens two copies side by side.

<a id="undo"></a>

## Undo is per copy

Undo is itself a change and syncs like one. Each copy (each device, each tab) undoes only its own changes, never another copy's or an agent's. An agent's change is taken back from the version history.

Why: Cmd+Z undoing what an agent just did on another device would surprise the person.

<a id="local-agents"></a>

## Local agents and edits outside MOGA

A local agent working through `moga mcp` or the CLI on a synced project is one more copy: its operations go to the room and show live in the browser. A file changed outside MOGA (an editor, `git checkout`) is noticed by a file watcher, which turns the difference into a `put` and sends it like any change.

<a id="media"></a>

## Media: both ways, with progress

Media syncs both ways through the cloud save's 32 MB chunks (`hub/projects.ts`, `ops/cloud.ts`), not through the socket.

- Adding a file uploads it first, with a progress bar; the change that uses it goes to the room only once the upload is whole, so any copy that receives the change can fetch the file. Other copies show "上传中 45%" for it meanwhile.
- The desktop app downloads new media at once, so the project folder is always whole for the CLI, agents and export. The browser downloads a file when it plays or exports it, and keeps it (browser storage is small).
- An upload or download cut off resumes at the next chunk, after a lost connection or a restart.
- A deleted file is kept 30 days, outside the quota, since the history may still use it, then removed.
- The quota stays the private space's 1 GB; a full space says so where the person added the file. Larger paid quotas come later.

<a id="chats"></a>

## Chats sync, and each chat has a home device

Chats are part of the document and sync from the first phase of chats. Each chat records its **home device**, where its turns run:

- A chat on Claude Code or Codex (the person's own CLI and subscription) runs on the computer that started it, since the engine's session it resumes lives on that computer (`~/.claude`, the Codex thread). Any other copy can read the chat and send a message: the room passes it to the home device, which runs the turn.
- A chat on an API engine (DeepSeek and others) keeps no state outside the chat, so a turn runs on the copy the message was sent from; any online copy can carry on the chat.
- API keys stay on each device and are never synced. A copy without a key asks for one, or passes the message to a copy that has one.
- When the home device is offline, a message waits ("电脑离线，上线后执行"), and the person can carry on here with an API engine instead (switching engine from the chat's messages, as `agent/chat.ts` already does).
- A chat runs one turn at a time. Messages sent from several copies wait in the order the room received them, shown as waiting everywhere.
- A turn's text and tool calls stream through the room to every copy as they come, and are not stored as they stream. When the turn ends, its messages are written to `chats/<id>.json` as one change. A copy that reconnects mid-turn picks up the stream where it is.

<a id="later"></a>

## Later

- **Several people on one project.** The room already applies changes from any number of copies and every change records who made it, so this is permissions (inviting, editing or reading), presence (who is here, what they selected, where an agent is working) and undo per person on top.
- **A remote MCP server** (`/mcp` with OAuth, for the Claude and ChatGPT directories): one more copy of the project, in the room, with previews drawn by an open Studio tab when there is one. It waits for live sync.

<a id="phases"></a>

## Order of work

1. The document live: room, revision, snapshot, join and catch-up, offline replay, undo per copy, turning it on per project, local agents and the file watcher.
2. Media both ways.
3. Chats and home devices.

Enforced by: [changes per property](../../test/sync-patch.test.ts), [two copies and a room](../../test/live-sync.test.ts). Each later phase adds its tests here.
