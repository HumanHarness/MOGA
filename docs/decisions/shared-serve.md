# Shared serve: one `moga serve` for every local agent

Status: **being built** (#2410): steps 1 to 7 of [§12](#steps) are, each said there as built, but for the turn per session of step 6. The direction was agreed by a person on 2026-12-22: local agents on a device share one `moga serve`,
`moga mcp` stays the command an agent starts and only forwards, and the shared `moga serve` notices a project file
changed without MOGA. What is still a person's to choose is in [§10](#decisions).

Beside it: the broker ([frame-supply.md](./frame-supply.md#broker)) lends the device's resources and runs nothing;
the shared `moga serve` runs operations, renders and the sync. The broker runs inside the serve on a thread of its
own, and the rest of the serve is one of its clients (settled 2026-12-23, [why](./frame-supply.md#broker-where)). The room a cloud project syncs through is
[sync.md](./sync.md); the Hub's remote MCP server is not part of this.

## 1. Today

Read in source at `621b8a58f` (`feature/wgpu`), before any of it was built; nothing was run.

| What                                             | How it is                                                                                                                                                                                                                                                                                            | Where                                                                                             |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| An agent's MOGA                                  | `moga mcp` is a process per agent and runs every operation in itself, with its own renderer; it leaves when its input closes                                                                                                                                                                         | `cli/moga.ts:156-160`, `mcp/server.ts:291`, `:474-487`                                            |
| Its project                                      | one variable per connection, changed by `use_project`, `open_project`, `new_project`; changing it closes the renderer of the project left                                                                                                                                                            | `mcp/server.ts:91-101`                                                                            |
| `moga serve`                                     | listens on `127.0.0.1:8790`; if the port is taken it fails, or with `--desktop` takes any free one. **No file says a serve is running, and a second one does not find the first**                                                                                                                    | `cli/moga.ts:188-191`, `ops/stage-server.ts`                                                      |
| The desktop app                                  | asks the fixed address whether anything answers and uses whatever does, without asking its version; otherwise starts `moga serve --desktop` as its child, which leaves two seconds after the app is gone                                                                                             | `studio/features/engine.ts`, `cli/moga.ts:141-154`                                                |
| MCP inside `moga serve`                          | `/p/<id>/mcp`, one address per project, which cannot change project (`fixedProject`); sessions kept in memory, dropped after 30 idle minutes; no test covers it                                                                                                                                      | `mcp/http.ts`, `mcp/server.ts:109-116`                                                            |
| Who may connect                                  | anything on the machine that sends a loopback `Host` and no `Origin`. **No token**: another user of the same machine can                                                                                                                                                                             | `server/http.ts:274-276`, `ops/local-guard.ts`                                                    |
| Studio's own chats                               | start each agent with the stdio `moga mcp`, never the address above                                                                                                                                                                                                                                  | `agent/engines.ts:48-58`                                                                          |
| One change at a time                             | a lock folder in the project, `history/lock`, across processes; a write is made beside the file and renamed over it                                                                                                                                                                                  | `ops/history.ts:296-335`, `ops/history-lock.ts`, `ops/write-atomic.ts`                            |
| A file changed without MOGA, **seen three ways** | (1) the preview: a folder watch that exists only while a Studio is connected, plus on a Mac a two-second look at the compositions; (2) live sync: the files' stamps every three seconds, only for a project in a room; (3) the history: at the next operation, whatever differs from the last commit | `server/http.ts:452-512`, `:62-68`; `ops/live-stamps.ts`; `ops/history.ts:369-379`, `:497-501`    |
| Whose change it was                              | a Studio chat's agent, whose own tool calls MOGA sees; anything else is made outside MOGA (step 2, [§12](#steps))                                                                                                                                                                                    | `ops/history-names.ts`, `mcp/server.ts`, `agent/files.ts`                                         |
| Live sync                                        | only `moga serve` talks to a room, one process per folder by a lock in the MOGA home; a `moga mcp` alone saves a snapshot about every 30 s if automatic sync is on, and is not in the room                                                                                                           | `cli/moga.ts:219-222`, `ops/live-owner.ts`, `ops/cloud-sync.ts:17`                                |
| Long work in `moga serve`                        | renders are jobs; ffmpeg, the engine and speech are processes of their own; PNG and frame decoding are worker threads. Two calls still hold the one thread: `spawnSync`                                                                                                                              | `ops/render-jobs.ts`, `ops/engine-render.ts:109`, `:118`; `test/server-unblocked.test.ts` (#2021) |
| Versions                                         | no two local MOGA processes tell each other their version                                                                                                                                                                                                                                            | not found anywhere                                                                                |

What follows from it, as findings (severity as in [the audit](./frame-supply-audit.md); all **read in source, not
reproduced**):

- **S1 (P1)** Two agents that write one file with their own tools were recorded under whichever called MOGA next
  (`settleLocked` took all that changed). Closed by step 2 ([§12](#steps)). Trigger: two outside agents in one project, each editing a composition
  file, one of them then calling any tool. Effect: a review batch holding another agent's change, and an undo of
  "its" change that takes back the other's.
- **S2 (P1)** With no Studio connected and the project not in a room, a file changed without MOGA is seen by
  nobody until the next operation; with a Studio connected off a Mac, a notice the system drops is a change the
  preview never draws. Closed by step 1 ([§12](#steps)).
- **S3 (P2)** Any local process of any user can drive a running `moga serve` (no token). Closed by the key
  ([§12](#steps)).
- **S4 (P2)** `spawnSync` in `ops/engine-render.ts` holds the server's one thread for the length of a conversion or
  a check; with several agents in one process that is every agent's and the Studio's wait. Closed by step 6
  ([§12](#steps)).
- **S5 (P2)** A serve of another version is used as found (the app adopts whatever answers on the port).
- **S6 (P3)** `sync.md` said both that the app watches the project folder and that live sync does not; the second
  is what the code does. Corrected with this document.

## 2. Requirements and parameters

The need is `design/axioms.json`'s ("agents do most of the work, people steer and approve"), and the constraints
are C1–C4 with [frame-supply.md](./frame-supply.md)'s RC2 (any process may die without a word) and RC3 (nobody
installs or looks after a process). These add to three requirements that were there, and are in the JSON since step 7.

|          | Requirement                                                                             | Design parameter                                                                                 |
| -------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| FR6.6    | Do every local actor's work on a device from one running state of each project.         | DP6.6 **The shared serve**: one `moga serve` per MOGA home; `moga mcp` forwards to it.           |
| FR6.6.1  | Be there for whoever needs it, once, without anyone starting it.                        | DP6.6.1 **Finding**: a lock and an address in the MOGA home ([§3](#life)).                       |
| FR6.6.2  | Keep each actor's place and name its own.                                               | DP6.6.2 **Sessions**: a connection has its own project and author ([§6](#sessions)).             |
| FR6.6.3  | Lose no change that was answered, and make none twice, when the shared process is lost. | DP6.6.3 **Calls by id**: committed before answered, known to the history ([§4](#loss)).          |
| FR6.6.4  | Let only this person's programs in, and work with a program of another version.         | DP6.6.4 **The door**: a channel only the user can open, and a hello ([§5](#door)).               |
| FR6.6.5  | Keep one actor's long work from delaying another's, or a person's hand.                 | DP6.6.5 **Work beside**: nothing long on the serving thread; a turn per session ([§8](#beside)). |
| FR1.11   | Know every change to a project, whoever made it and by what.                            | DP1.11 **The watch**: one look per open project that everything else is given ([§7](#watch)).    |
| FR1.11.1 | Take a change only when it is complete.                                                 | DP1.11.1 **Settled**, and shown only if it parses.                                               |
| FR1.11.2 | Show, keep, record and send the same content.                                           | DP1.11.2 **One reading**: read once, recorded first, then handed on.                             |
| FR1.11.3 | Name who changed it only when that is known.                                            | DP1.11.3 **Named or outside**: an author is one MOGA saw write.                                  |
| FR1.11.4 | Never replace a change unseen.                                                          | DP1.11.4 **Compare before replace**: an operation writes only over what it read.                 |
| FR17.1   | Keep a project in its room while anything on the device is working on it.               | DP17.1 **The serve is the copy**, whoever started it ([§9](#sync)).                              |

Design matrix (X: the requirement needs that parameter):

|         | DP6.6.1 | DP6.6.4 | DP6.6.2 | DP6.6.3 | DP1.11 | DP6.6.5 | DP17.1 |
| ------- | :-----: | :-----: | :-----: | :-----: | :----: | :-----: | :----: |
| FR6.6.1 |    X    |         |         |         |        |         |        |
| FR6.6.4 |    X    |    X    |         |         |        |         |        |
| FR6.6.2 |         |    X    |    X    |         |        |         |        |
| FR6.6.3 |    X    |         |    X    |    X    |        |         |        |
| FR1.11  |         |         |    X    |         |   X    |         |        |
| FR6.6.5 |         |         |    X    |         |        |    X    |        |
| FR17.1  |    X    |         |         |         |   X    |         |   X    |

Lower-triangular in this order: **decoupled**. Finding and the door first, then sessions and calls; the watch needs
sessions only to name an author; the sync needs the watch and a serve that is there. Before, it was **coupled** in
two places: who changed a file was decided by which process called next (FR1.11.3 hung on DP6's transport), and
seeing a change hung on a Studio being connected or a room being joined (FR1.11 on DP17 and on the Studio).

## 3. Starting, finding, leaving

<a id="life"></a>

Models: `formal/shared-serve/Serve.tla` (`OneServe`, `TwoServes`); `Leave.tla` for finding, starting and leaving.

**One for a MOGA home.** A serve holds a lock the system releases when the process ends (`<home>/serve/serve.lock`, as
the broker holds its own), and writes beside it `<home>/serve/serve.json`: its pid, when it started, where it listens,
its version and the versions of the forwarding protocol it speaks. Only the holder of the lock writes that file. A
process that wants a serve reads the file and connects; if nothing answers and the lock can be taken, there is no
serve, and it starts one and waits for the file. Of two started at once, one takes the lock and the other leaves
(`TwoServes` is that guard turned off). A file left by a dead serve is known by the lock being free.

**Started by whoever needs it**, the same way by all: `moga mcp`, the desktop app, a command that needs a running
project. It is started on its own, **not as anyone's child**: today's serve leaves two seconds after the app that
started it (`cli/moga.ts:141-154`), which under this design would end every agent's work when a person closes a
window.

**The desktop app** finds or starts the serve as an agent does. Opening the app while agents work uses the serve
they started; closing the app closes the app's connection and nothing else. The app no longer asks a fixed address
whether something answers: it reads the file, and it checks the version ([§5](#door)).

**Where it listens.** For the Studio's pages, HTTP on the loopback address as now, 8790 if free and any free port
otherwise, written in the file. For forwarders, a channel only the user can open ([§5](#door)).

**Closing the last window, and the tray.** <a id="tray"></a> Settled 2026-12-22. The interface can be unloaded
while work goes on: an export is a process of its own with its own device, and the serve is nobody's child, so
neither needs a window. What closing the last window does depends on whether anything is being done:

| When the last window is closed                                    | What happens                                                                                |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| an export is running                                              | the app goes to the tray and the export goes on; said once: "still exporting, see the tray" |
| an agent is connected, or a project is in a room with unsent work | the app goes to the tray; said once                                                         |
| nothing is being done                                             | the app quits; the serve leaves by its own rule below                                       |

Closing is not always "to the tray": a tool for making things that stays running after its window is closed, with
nothing to do, reads as one that cannot be quit. In the tray the app keeps no stage, no decoder, no kept frame and
no device ([frame-supply.md](./frame-supply.md#windows), rule 5); what it shows there is the export's progress,
"open", "stop the export" and "quit" (asked again while an export runs). A finished export is told by the
system's notification, and with nothing else to do the app then quits. On a Mac, where closing a window never quit
an app, the same holds with the Dock in place of the tray. **Until the serve is nobody's child** (step 3 of
[§12](#steps)) only the lesser form can be built: the app's process stays and its windows are unloaded, because
today the serve and the export under it end two seconds after the app does (`cli/moga.ts:141-154`).
Built as step 6a of [§12](#steps), which says what checks it.

**Leaving.** Options:

|                                       | For                                            | Against                                                                                  |
| ------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------- |
| (a) leaves when idle for some minutes | nothing is left running that nobody uses (RC3) | the next agent pays a start                                                              |
| (b) stays until the person signs out  | no start to wait for; a room is never left     | a process nobody asked for, holding a renderer's memory                                  |
| (c) leaves with its last connection   | simplest                                       | an agent that makes a call a minute starts it every minute; a room is left between calls |

**Settled 2026-12-22: (a)**, in two cases, both with no connection, no job running and nothing unsent to a room (a
connection to the [broker](./frame-supply.md#broker) counts, unless it is of a process the serve started itself):

- **The app quits and nothing else uses the serve: it leaves at once.** This is a person using the desktop app
  alone: the app's quit is a message to the serve, the serve looks whether it is idle, and it is. Nothing is left
  running after the app is closed.
- **No app, only agents: it leaves ten minutes after it became idle.** The serve is nobody's child, so an agent's
  connection closing ends nothing by itself; the wait is what keeps an agent that calls once a minute from paying
  a start each time, and what ends a serve that an agent's program forgot.

A serve that has left is started again by whoever next needs it, as above: the app when it opens, `moga mcp` at
its next call. Idle is decided by the serve alone; before it leaves it gives up the lock last, so a forwarder that
connects in that moment either is served or finds no serve and starts one, never a serve that is leaving.

## 4. When the serve is lost

<a id="loss"></a>

Model: `Serve.tla` (`AppliedOnce`, `Truthful`, `Done`; `SentAgain`, `AnswerFirst`).

A serve can die, and a connection can close while both ends live. What holds:

1. **A change that was answered is in the history.** An operation's write is made beside the file and renamed
   over it, and its commit is recorded under the project's lock, before the answer is sent (today's order,
   `ops/history.ts` `around`; `AnswerFirst` is the other order and tells an agent of an edit that is not there).
2. **A call has an id, and the history keeps it.** The forwarder gives every call an id and sends the same call
   again, with the same id, after a loss. A serve that is asked for a call whose id a commit already carries
   answers with that commit and makes nothing (`SentAgain`: without it, a serve that died after the commit and
   before the answer makes the edit twice). The id lives in the commit, not in the serve's memory, so the next
   serve knows it.
3. **A call names its project.** Sent again it is the same call for the same project, whatever the agent's
   project is by then; the serve never takes "the connection's project now" for a call it gets to later. This rule
   came from the model: its first version let a call sent again land in the project the agent had moved to
   (`RightProject`; the guard turned off is `ByCurrent`).
4. **The forwarder comes back by itself**: it finds or starts a serve ([§3](#life)), says hello, says which
   project its agent is on, and sends again what was not answered. The agent sees a slower call, not an error.
5. **What was only in the serve is gone and is said to be gone**: a render or an export that was running is
   reported failed with "the server restarted", and its half-written output is swept as any half-written file is.
   A call that changes nothing (a look, a search) is simply made again.
6. **An operation cut off between its writes.** An operation that writes several files notes each file's content
   before its first write (`ops/history.ts:361-382`) and puts its own writes back if it fails. A serve that dies
   in the middle leaves some files written and no commit. The serve that starts next finds the note under the lock
   and puts them back, since the call was not answered and will be sent again (`PutBack.tla`;
   as built, [§12](#steps) step 5).
   A power cut ends the agent too, and nobody makes its call again. So the note is not flushed, and one that is not
   whole on the disk, or names a content that is not, is dropped with the files left as they are.

**May `moga mcp` do the work itself when no serve can be had?** Today it always does. Options:

|                                                          | For                                                                                         | Against                                                                                                                                                                                                  |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) never: it reports that no serve could be started     | one way of working; a broken serve is seen and fixed                                        | an agent stops where today it would go on                                                                                                                                                                |
| (b) whenever the serve does not answer in time           | an agent is never stopped                                                                   | a serve that is slow, not dead, gets a second process working in the same projects: two renderers, a watch that one of them does not run, and a failure nobody hears of                                  |
| (c) only when no serve lives **and** none can be started | an agent goes on in the one case nothing else can help (a serve that will not start at all) | two code paths to keep; edits stay safe (the project's lock is across processes, and a second copy in a room is refused, `SyncBusy`), but that agent's direct edits are seen only as they are today (S2) |

**Settled 2026-12-23: (a).** `moga mcp` forwards and does nothing else. With no serve it starts one
([§3](#life)), which is what "an agent works with no app open" needs; when one cannot be started it says so, with
the reason the start gave, and a serve that lives and does not answer is waited for and then reported. It does not
work around either. (c) was the first recommendation and is not taken: the one case it adds is a serve that will
not start at all, and the work it would then do itself is the same code on the same device, likely to fail for the
same reason, at the price of a second way of working kept for good. So the operations, the renderer, the browser,
the worker threads and the speech **leave `moga mcp`** and live in the serve alone.

**Two ways to a project, and no third.** <a id="ways"></a> Where a project's state is kept decides where an agent
connects:

|                         | A cloud project                                                                   | A project in a folder on this device                                                    |
| ----------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Who holds it            | its room on the Hub                                                               | the shared serve                                                                        |
| An agent connects to    | the Hub's signed-in MCP server (`/mcp/projects`, `sync.md#remote-mcp`), over HTTP | the serve: the Studio's own agent directly, an outside agent through `moga mcp`         |
| A local serve is needed | **no**                                                                            | yes, started by whoever needs it                                                        |
| Edits                   | MOGA's operations, by the same names and schemas, run by the Hub's engine         | MOGA's operations, run by the serve; and files written directly, watched ([§7](#watch)) |
| A frame, a render       | not there: `open_in_moga` gives a link to the browser or the app                  | there: the engine, the decoders and an export are on the device                         |
| Media                   | its bytes are not sent to the agent                                               | read where it lies                                                                      |

The left column is `hub/mcp-projects.ts` as read at `b3f4c5588` (its opening comment and `PROJECT_TOOLS`), not
run. What this asks of both: **an operation is one piece of code with one result**, whichever of the two runs it
(the Hub loads an engine of its own for this, `hub/engine.ts`; that the two give the same result was not checked
here), and an agent is told at the start which of the two it is on and what is not there, not by a call that
fails. A project in a folder that is also in a room can be changed from both sides; which change stands is
`sync.md`'s, with the serve as this device's one copy ([§9](#sync)).

**One server on a device** (direction confirmed 2026-12-23). The serve is the backend and the MCP server at once:
it already speaks MCP over HTTP (`/p/<id>/mcp`, [§6](#sessions)). `moga mcp` is not a second server. It is a pipe
from an agent's standard input and output to the serve, for an agent that is set up with a command, and it is what
finds or starts the serve so that nobody has to. An agent that speaks MCP over HTTP may connect to the serve
directly, with the address and the secret of [§5](#door); it reaches the same serve and the same tools.

The pipe stays in the CLI, in TypeScript: it is what `npx` already gives every agent, and a program of its own in
another language would have to be built and shipped for each system to save a start that happens once for each
agent. What keeps it light is what it loads, not what it is written in: **it loads no operation, no renderer and
no engine**, only the reading of `serve.json`, the channel and the copying of messages, and a check
(`test/agent-surface.test.ts` is the place) fails when the forwarder's entry reaches `ops/`. How much memory one
holds: about 18 MB of its own and 67 MB with what Node shares, bundled as it is shipped (2026-12-23, Linux, Node 26, one
run). Any number of them use the one serve.

**Which of the two ways an agent should take.** An agent with a machine of its own (a coding agent on this device,
or in a sandbox where MOGA can be installed) works on a folder through a serve there, and its changes reach a
cloud project by live sync: it can look at frames, because an engine is beside it. An agent with nowhere to
install anything (a chat with a connector) has only the Hub's MCP server. `v0.3.0` has both
(`hub/mcp-projects.ts` is in that tag); whether the second is used by anyone was not looked at.

**Looking at a frame from the cloud's side: direction agreed 2026-12-23, not tried.** <a id="cloud-look"></a> The Hub has no means
to draw (it runs in Workers; whether another product of the same provider could run the engine was not looked
into), and an agent that cannot see what it made cannot judge it. So a look is **drawn by a device that has the
project open**, and the Hub only carries it:

1. the agent asks the Hub for a frame (`look`, by the name and schema the serve's has);
2. the Hub puts the ask into the project's room;
3. one open copy, the desktop app or the web app in a browser, draws the frame with its own engine and sends the
   picture back through the room;
4. the Hub answers the agent with it. With no copy open it answers so, with the link `open_in_moga` gives, and
   does not fail.

Only a look: a still, answered in seconds. A render of a span and an export stay what a person starts on their own
device. Of several copies open, the desktop app answers before a browser, and the asking person's own before
another's. A drawing service in the cloud, if one is ever wanted for when no device is open, would be one more
copy answering the same ask, so this does not have to change for it. **Not known, and each decides whether this
works at all**: whether the browser built into a chat app runs the web engine (it needs WebGPU); whether a tab
that is not in front still draws in time; how long such a client waits for a tool's answer.

## 5. Who may connect, and versions

<a id="door"></a>

**The door.** Forwarders connect over a channel in the MOGA home that only the user can open: a socket file with
the home's rights, a named pipe on Windows whose rights name the user alone. No token is passed and no port is
open for it. The Studio's pages still need HTTP: the serve has a secret, kept in the MOGA home (readable
by the user alone; as built, [§12](#steps)), and a request must carry it. The desktop app hands it to its window; the address the Studio
shows for an outside agent (`/p/<id>/mcp`) carries it too.

That last point breaks addresses already pasted into an agent's settings. **Settled 2026-12-22: the secret is
required from the first release**, and an address without it is refused with a message that says where the new one
is. Nobody uses these addresses yet, so nothing is kept working for them.

**Versions.** The desktop app and an `npx` copy are updated apart, so a forwarder may be older or newer than the
serve it finds.

- **The forwarder is a pipe.** It carries MCP messages and adds a hello: its own version, the forwarding protocol
  versions it speaks, the folder it was started in, `--project`, `--by`, `--lint`. The tools, their descriptions
  and the operations are the serve's. So an old forwarder with a new serve offers the new tools, and a new
  forwarder with an old serve the old ones, and neither needs the other's code.
- **The protocol has a version** settled in the hello; fields a reader does not know are ignored and none is given
  a new meaning. No version in common: the forwarder is refused with both versions named, and says so to its
  agent ([§4](#loss)).
- **Nothing before the shared serve is carried over** (settled 2026-12-22): a serve of today's kind is not found,
  not handed over and not spoken to. The rules below are between versions that both have the shared serve.
- **A newer program does not stop a serve that others are using.** It asks for a handover: the serve takes no new
  job, finishes the calls it has, tells its sessions "restarting", and leaves; the newer program starts its own,
  and forwarders come back as after a loss. A serve with a job running (an export) hands over when the job ends,
  and the app says so ("an export is running in the older MOGA; updating after it"). An older program never asks a
  newer serve to leave.
- **The desktop app needs a serve at least as new as itself** (its native window speaks the serve's HTTP; its
  pages are served by the serve and always match it). Finding an older one, it asks for the handover above.

## 6. Each connection its own project

<a id="sessions"></a>

Model: `Serve.tla` (`OwnProject`, `RightProject`; `OneProject`).

`createMcpServer` already keeps the current project in a variable of the connection (`mcp/server.ts:91`), and a
call is already run with a context made for that call (`:284-291`). The address in `moga serve` cannot change
project only because it was made for the Studio's open project (`fixedProject`). So:

- **A session** is one forwarder's connection: its current project, its author (the session's name, the program
  that connected, or `--by` for a Studio chat's turn), its lint mode. `use_project`, `open_project` and
  `new_project` change that session's project and nothing else: not another session's, not the project a Studio
  window shows, not "the project opened last" that a new session starts on when none is named.
- **A project's running state is shared**: one renderer, one set of caches, one watch, one room connection per
  project, used by every session and window on it, counted, and let go some minutes after the last one leaves.
  Changing project no longer closes a renderer (today `mcp/server.ts:98` does, which would close it under
  another session).
- **`/p/<id>/mcp` stays** as it is, fixed to its project, for agents set up with that address.
- **Starting project**: the one named, else the folder the forwarder was started in, else the one opened last on
  the device, as now (`startDir`), worked out from the hello, since the serve's own folder means nothing.

## 7. A file changed without MOGA

<a id="watch"></a>

Agreed 2026-12-22: the shared serve notices, for every project it has open, with or without a Studio window and
whether or not the project is in a room. Model: `formal/shared-serve/Watch.tla`.

### 7.1 One look, three sources

For each open project (one with a session, a window, a room or a job) the serve keeps **one** record of its files'
stamps, the one live sync already keeps (`ops/live-stamps.ts`: size, modified time, inode), and one reading of the
files. Three things make it look:

1. **An operation says it wrote** (`history/written`, `ops/write-signal.ts`): at once, exact, from any process.
2. **The system says something changed** (the folder watch): fast, and not to be trusted. It drops notices on a
   Mac, stops hearing a folder renamed into place on Linux, and differs on Windows (`sync.md`, 2026-12-12). A
   notice only brings the next look forward; it never says what changed.
3. **Time**: every three seconds, or thirty times as long as the last look took if that is more, at most a minute
   (`LOOK_MS`, `SPACE`, `LOOK_MAX_MS`, as live sync has it). This is the one that is true: `NotifyOnly` is the
   model without it, and a write the system did not tell of is then never seen.

A look that finds a change is followed by another 150 ms later (five times the look's length if that is more),
whichever of the three brought it, so what a timed look finds does not wait for the next timed one to settle.

The preview's events, the history and live sync are **given** what the look found. None of them reads the folder
itself (`SeparateReads`: a reader of its own shows or sends what the history does not have).

**What it costs when nothing happens.** A look is one `stat` per synced file: compositions, JSON, and media by
stamp only, never by content. At three seconds and a pause of thirty times its length, looking takes at most about
3 % of one core however large the project (`live-stamps.ts`'s own bound). A project nobody has used for ten
minutes is closed and not looked at; opening it again is [§7.3](#down). These intervals are today's for live sync,
carried over. Measured 2026-12-22 on a made project of 20,000 media files and 300 compositions, on a four-core
Linux container busy with the tests: a look takes 125 ms (median of 20, 174 ms at the most), so it is made every
3.75 s; opening the project, with every file the history keeps read once, takes 0.5 s. Not measured on a Mac, on
Windows or on a slow disk.

### 7.2 When a file counts as written

<a id="written"></a>

A write by an agent's tool is not one step: it may truncate and fill, write a temporary file and rename, or save
several times in a row.

- **Settled.** A changed file is taken when its stamp is the same in two looks 150 ms apart (after a notice) or in
  two timed looks. Before that nothing has it: not the history, not the preview, not the room (`NeverHalf`;
  `TakeHalf` is a taking that does not wait).
- **Settled and it does not parse** (a composition or JSON). Settling cannot tell a tool that stopped half way from
  an agent that wrote the file wrong: both leave a stable file that does not parse. So the two are one case, a
  **broken** content, and it goes two ways:
  - **The history takes it**, as it takes any settled content, but only on the slow path: the same stamp in two
    _timed_ looks, three seconds or more, never the 150 ms after a notice, so that a tool pausing in a long write
    is seldom caught. It is a version marked "does not parse", under whoever made it by the rule of
    [§7.5](#whose) (a write a chat's turn saw is matched by content, parsing or not; otherwise outside). Were it
    left out, the file on disk would be a content nobody has, and the next write over it would lose it unseen
    (`DropBroken`).
  - **The preview, the frames and the room do not** (`Sound`; `ShowBroken`). They keep the last version that
    parses, and that is what a peer in the room has. The file on disk is not touched. The error is shown in the
    Studio and comes back with the next answer to each session on that project, as a lint error does. An operation
    on that file fails with the same error and changes nothing.
  - **It ends** when a content that parses settles (taken as any other, the broken one staying in the history
    behind it), or when someone undoes: the version before is the last that parsed, and undoing writes it back.
- **Saved several times.** Each look sees the newest; the ones between are not seen ([§7.6](#bounds)).
- **A temporary file renamed over.** The stamp has the inode, so the file is seen as changed. Names that are
  somebody's temporary file (a leading dot, `~`, `.tmp`, `.part`, `.partial`) are never taken, as now.
- **Removed.** A file is gone when two looks in a row do not find it, so a save that removes and writes again is
  not a removal. A removal and a new file with the same content are recorded as a rename.
- **Many at once** (`git checkout`, a sync tool). A look that finds changes looks again; the set is taken when a
  whole look finds nothing newer, or after five seconds whatever is stable then. It is one change for the preview,
  one commit, one message to the room.
- **A git lock.** While `.git/index.lock` lies in the project the five-second cut is not made: git is taken to be
  still writing, and the set waits for a whole look that finds nothing newer. **The lock never holds a taking for
  more than ten seconds after the last change seen in the project's files, nor more than a minute after the first
  change of the set.** After that what is settled is taken, lock or not, and the Studio says once that a git lock
  was left in the project. A lock git left when it died therefore costs each later change ten seconds and stops
  nothing (`StaleLock` is a lock with no such bound: nothing is ever taken again). Taking in the middle of a slow
  checkout because the bound ran out makes two changes of what was one; nothing is lost by it. Ten seconds and a
  minute are proposals, **not measured**; the measure is the longest pause between two files in a checkout of the
  largest project, on the slowest disk supported.

### 7.3 Changed while no serve ran

<a id="down"></a>

A serve that opens a project compares its files with the history's last commit (by content for text, by stamp for
media) and, for a project in a room, with what the room last agreed (`sync/<room>.json`, as now). What differs is
one change, recorded as made while MOGA was not running. `NoStartLook` is a serve that takes the files as they are
for what it knows: what was written while it was down is then seen by nobody.

### 7.4 One content for everything

What a look takes is read **once** and given a number, in this order: **recorded** in the history (the bytes, so
they can be had back), then given to the frames (kept frames are named by content, so those of the old content are
simply no longer asked for), the preview, and the room. Nothing is shown or sent that the history does not have
(`Recorded`). The history keeps what the file was, **whether or not it parses**: a file an agent broke is a
version like any other, and the last one that parsed is one undo away. The frames, the preview and the room are
given it only if it parses ([§7.2](#written), `Sound`); a broken version stops at the history.

### 7.5 Whose change

<a id="whose"></a>

A change is recorded under an agent **only when that agent is known to have made it**:

| How it is known                                                                                                                  | Recorded as                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| An operation through MOGA                                                                                                        | its session, as now                                                                                       |
| A Studio chat's agent: MOGA started it and sees its tool calls, which name the file; the content on disk is what that call wrote | that turn                                                                                                 |
| Anything else: an outside agent's own file tools, an editor, `git`, a sync tool                                                  | **outside**, with the sessions connected to the project then listed beside it as a fact, not as an author |

An outside agent edits files with the tools of its own harness, and MOGA sees only that a file changed. **It is not
asked to say what it wrote**: a tool for that (`wrote { files, message }`) was built in step 2 and taken out before
it was merged, settled 2026-12-23. It would be one more call after every edit that a harness's own edit tool does
not make, and one an agent can forget or get wrong.

The rule before (the next caller takes everything, S1) is gone: `NextCallerClaims` is that rule, and it records one
agent's write under another. The cost is real: an outside agent's direct edits are missing from its session's batch
for review. They are in the history as made outside, each a version to look at and take back. Nothing is guessed from
who was connected, not even when one agent was alone on the project ([§10](#decisions)): a person may have edited
the file by hand meanwhile.

### 7.6 Beside an operation, and what cannot be promised

<a id="bounds"></a>

**An operation and a direct write.** An operation reads the file under the project's lock (anything written
outside before that is recorded first, as `around` does now) and writes beside it. **Before it renames, it compares
the file with what it read**; if it differs, the direct write is recorded, and the operation is run again on the
new content (once; then it fails with "the file changed while it was being edited"). `BlindWrite` is an operation
that does not compare: it replaces a settled content nobody has.

**What holds, and what does not:**

| Case                                                                                    | Result                                                                                                                                 |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| A writes the file; a look passes; B writes it                                           | **both kept**: A's content is a version in the history, B's is the file                                                                |
| A writes; B, which read the file before A wrote, writes its own whole file after a look | **both kept, and A's change is no longer in the file.** Nothing is lost, but nobody merged, and MOGA cannot tell (below)               |
| A writes and B writes **between two looks**                                             | **A's content is gone.** No look saw it, and nothing that looks can get it back. Not promised                                          |
| A tool writes while an operation is between comparing and renaming (microseconds)       | **that write is gone and unseen.** A tool that takes no lock cannot be kept out; the window is made as short as it can be              |
| A file half written when the tool dies, or written wrong                                | **a version in the history marked "does not parse"**, said as an error; the preview, the frames and the room keep the last that parses |
| git dies and leaves `.git/index.lock`                                                   | each later change is taken at most ten seconds late; nothing stops ([§7.2](#written))                                                  |
| A serve dies with a change it had seen and not recorded                                 | found again at the next start ([§7.3](#down))                                                                                          |

The third row is in the model as a property the design itself breaks: `EveryWrite.cfg` asks that every settled
content ever on disk is in the history (`Kept`), and TLC finds the two writes between two looks. Taking a content
the moment the system gives notice would save some of these and none for certain.

**Told of going over another's change.** MOGA does not know what an outside agent had read before it wrote, so it
cannot say that one went over another's change. It can only state a fact: two versions of one file made outside
within the last minutes, both in the history to compare.

**Keeping two agents apart.** Two ways were weighed:

|                        | (1) Edit through MOGA                                                                                                | (2) Each agent a copy, joined after                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| How                    | operations, one at a time under the lock, each a change to one thing                                                 | project branches (FR6.2): each agent works from a recorded start and its changes are brought together |
| Two agents on one file | both changes stay; the same property twice is the later one, as in a room                                            | both stay; a clash is shown when they are joined                                                      |
| What it asks of agents | to use MOGA's operations where they now write files; not every edit has an operation (#1905 is why agents write TSX) | nothing while working; someone joins the copies                                                       |
| A person watching      | sees every change as it lands                                                                                        | sees one agent's copy at a time until they are joined                                                 |
| Cost                   | none new                                                                                                             | a copy of the project's files for each agent, and a renderer for each copy                            |

**Settled 2026-12-22: one folder, and nothing else.** Agents write the project's files directly, or through
MOGA's operations, as coding agents write one repository: two that write one file do collide, and MOGA does not
make copies to keep them apart. (2) is not built and not offered. What MOGA owes them is what is above: each
change recorded with its author or as outside, and the two told when one went over the other's.

## 8. Long work beside other work

<a id="beside"></a>

One process now serves every agent and the Studio, so one agent's long call is everybody's unless it is kept
beside:

- **Nothing long on the serving thread.** No synchronous process call (S4), no large file read or parsed in place. `test/server-unblocked.test.ts` (#2021) counts the turns the
  thread took while a project opened; it is widened to count them while each kind of operation runs, and a turn
  that waits longer than a frame is a failure.
- **Heavy work is a job** in a process or a worker of its own, as renders, ffmpeg, the engine and speech already
  are, and asks the broker for its memory by class: an agent's job is `asked`, a person's preview is `now`.
- **The project's lock is held only to read, change and record**, never across a render, a download or a
  transcode. A project's edits are one at a time by design; another project's are not delayed.
- **A turn per session**: of jobs waiting, each session's oldest goes before any session's second, so an agent
  that queues twenty renders does not hold another's one behind them.
- **The Studio's own requests** (a frame for the playhead, a list for a panel) are never queued behind a job.

## 9. Live sync with no app open

<a id="sync"></a>

The serve is the device's one copy of each project in a room, as now (`sync.md`); what changes is that an agent
can be why it is running.

- A project with a session on it is open, so a project in a room is in its room **while only agents work**: an
  edit reaches the room without the app being opened (#2410). Today it waits for the app, apart from a snapshot
  about every 30 s.
- **One connection for the device** is kept twice over: one serve for a MOGA home ([§3](#life)), and the lock for
  each folder that exists now (`ops/live-owner.ts`), which still refuses a stray second process (an old
  `moga serve`, an old `moga mcp` that still works alone).
- The snapshots a lone `moga mcp` saves (`keepSynced`, `mcp/server.ts:480`) are the serve's work once the
  forwarder does none of its own, and go from `moga mcp` with the rest ([§4](#loss)).
- **The serve does not leave with something unsent** ([§3](#life)); what a dead serve had not sent is found at
  the next start by the comparison that exists (`sync/<room>.json`).
- What a look takes ([§7](#watch)) is what is sent: live sync stops keeping stamps of its own and is given the
  watch's.

## 10. For a person to settle

<a id="decisions"></a>

|         | Question                                                                                   | Options                                                                           | Recommended                                                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **S-A** | When does the shared serve leave? ([§3](#life))                                            | when idle some minutes · never · with its last connection                         | **when idle**: at once when the app quits and nothing else uses it, else after ten minutes; settled 2026-12-22                                                 |
| **S-B** | May `moga mcp` work alone when no serve can be had? ([§4](#loss))                          | never · whenever the serve is slow · only when none lives and none starts         | **never**, settled 2026-12-23: it forwards, starts a serve when there is none, and says why when it cannot. A cloud project needs no local serve ([§4](#ways)) |
| **S-C** | Addresses already given to agents, once a secret is needed ([§5](#door))                   | refuse at once · accept for one release with a warning                            | **refuse at once**, settled 2026-12-22: nobody uses them yet                                                                                                   |
| **S-D** | A newer app finds an older serve with an export running ([§5](#door))                      | wait for the job · ask the person · stop the job                                  | **wait, and say so**, between versions that both have the shared serve; nothing older is carried over, settled 2026-12-22                                      |
| **S-E** | A direct change with one agent session on the project ([§7.5](#watch))                     | outside · outside unless it says so · that session, marked "probably"             | **outside**, always, settled 2026-12-23: the rule is not to guess, and an outside agent has no tool to say so                                                  |
| **S-F** | Two agents in one project by default ([§7.6](#bounds))                                     | one folder, through MOGA, direct writes watched · a copy each, joined after       | **one folder** and no copies at all, settled 2026-12-22: agents write the files as coding agents do                                                            |
| **S-G** | Which program is the forwarder's channel: socket and pipe, or HTTP with the secret for all | a channel only the user can open · the one HTTP port                              | **the channel**, settled 2026-12-22: nothing listens that another user can reach                                                                               |
| **S-H** | What closing the last window does ([§3](#tray))                                            | always quit · always to the tray · to the tray only while something is being done | **only while something is being done**, decided 2026-12-22                                                                                                     |

## 11. Checking it

### 11.1 The models

`formal/shared-serve/`, run by `pnpm verify:shared-serve` (`node formal/shared-serve/check.mjs`). TLC from
`tla2tools` 1.7.4, Java 21, `-Xmx1g`, two cores, 2026-12-22, Windows 11: exit 0, **all seventeen configurations there were then gave what was expected**. `Watch` changed with
step 2 as built (only a Studio chat's agent can be named); all seventeen again gave what was expected on 2026-12-23
(Linux, four cores), and its table below is of that run.

**`Serve`**: two agents with one edit each, two projects, one serve death, one connection closed with both ends
alive, so up to three serves. Safety `TypeOK`, `OneServe`, `AppliedOnce`, `Truthful`, `OwnProject`,
`RightProject`; liveness `Done` (every edit is made and its agent told) under weak fairness of starting,
connecting, sending, making and answering.

| Configuration | Switch off    | Result                  | States |
| ------------- | ------------- | ----------------------- | ------ |
| `Serve`       | none          | no error                | 22,861 |
| `TwoServes`   | `OneLock`     | `OneServe` violated     | 3      |
| `SentAgain`   | `ById`        | `AppliedOnce` violated  | 1,029  |
| `AnswerFirst` | `CommitFirst` | `Truthful` violated     | 17     |
| `OneProject`  | `PerSession`  | `OwnProject` violated   | 23     |
| `ByCurrent`   | `Carried`     | `RightProject` violated | 227    |

**`PutBack`**: one operation that writes two files, a serve that dies twice at any step (while it puts back too), and a
program that writes each file once without the lock. Safety `Whole` (done, each file has it once), `OutsideKept` (what the
program wrote stays); liveness `Told`. Run 2026-12-24 (Linux, four cores) with the step 5 code, which it describes.

| Configuration   | Switch off  | Result                 | States |
| --------------- | ----------- | ---------------------- | ------ |
| `PutBack`       | none        | no error               | 1,083  |
| `NoteLate`      | `NoteFirst` | `Whole` violated       | 1,081  |
| `DoneTakenBack` | `AskDone`   | `Whole` violated       | 470    |
| `PutBackBlind`  | `OnlyOwn`   | `OutsideKept` violated | 123    |

`Whole` does not hold for a file the program wrote on top of a half made operation: putting it back would lose the
program's, so it stays, and the operation is made on it again.

**`Leave`**: two programs that want a serve, up to two that leave and one that dies at any step, so up to eight
started. Safety `TypeOK`, `OneServe`, `NoneDropped` (a serve that leaves drops no request it took), `FileTrue` (while a
serve answers, the file is its own); liveness `Served` (every program is in the end answered). Run 2026-12-23 (Linux,
four cores) with the step 3 code, which it describes.

| Configuration   | Switch off | Result                 | States |
| --------------- | ---------- | ---------------------- | ------ |
| `Leave`         | none       | no error               | 18,095 |
| `LeaveTwoSteps` | `OneStep`  | `NoneDropped` violated | 306    |
| `LockFirst`     | `LockLast` | `OneServe` violated    | 116    |

**`Watch`**: one file, two agents writing it with their own tools in two steps each (a Studio chat's,
whose writes MOGA sees and names, and one outside, which nobody names), each write leaving a content that parses
or one that does not, an operation through the serve, three writes in all, notices given or not, one
serve death, and a git lock that lies there from the start and never goes, or none. Safety `TypeOK`, `NeverHalf`,
`Recorded`, `Sound`, `Honest`, `NoSilentOverwrite`; liveness `Caught` (left alone, the settled content on disk
is recorded, and shown and sent if it parses) under weak fairness of looking, showing, sending, starting and an
operation's write.

| Configuration      | Switch off   | Result                       | States  |
| ------------------ | ------------ | ---------------------------- | ------- |
| `Watch`            | none         | no error                     | 436,734 |
| `NotifyOnly`       | `Poll`       | temporal property violated   | 124,065 |
| `NoStartLook`      | `StartLook`  | temporal property violated   | 105,468 |
| `TakeHalf`         | `Settled`    | `NeverHalf` violated         | 23      |
| `DropBroken`       | `KeepBroken` | temporal property violated   | 96,694  |
| `ShowBroken`       | `Parses`     | `Sound` violated             | 295     |
| `StaleLock`        | `LockBound`  | temporal property violated   | 96,329  |
| `SeparateReads`    | `OneSource`  | `NeverHalf` violated         | 24      |
| `NextCallerClaims` | `NoGuess`    | `Honest` violated            | 75      |
| `BlindWrite`       | `Compare`    | `NoSilentOverwrite` violated | 460     |
| `EveryWrite`       | **none**     | `Kept` violated              | 69      |

`EveryWrite` is not a guard turned off. It is the design, asked for the one thing it does not promise
([§7.6](#bounds)), so that the limit is a checked statement and not a sentence.

What the figures do and do not say:

- States for a failing configuration are those reached before the first violation, and for one that breaks a
  liveness property how far TLC had got when it looked; both change between runs. The verdicts did not.
- **What the first versions got wrong.** `Serve` first let a call sent again take the agent's project of that
  moment, and broke `RightProject` with every guard on; rule 3 of [§4](#loss) is the correction. It then failed
  `Done`: a forwarder that connected to a new serve before it knew the old answer was lost waited for ever; a new
  connection now sends again what was not answered.
- **Abstractions.** A content is a number and a file is one cell; settled is one bit and parsing another; time is
  absent, so "within seconds" is `Caught`, a liveness property, the intervals of [§7.1](#watch) are measurements
  still to take, and the ten seconds a git lock may hold a taking back are one look. A git lock that goes is not
  modelled: it only delays. A commit and the write it records are one step. Versions, the door, the queue of
  jobs and the room are in neither model. The instant between comparing and renaming is not modelled: the row of
  [§7.6](#bounds) that says a write there is lost is a statement about the system, not a result.
- `formal/sync` (the room, a copy, a restart) and `formal/agent` are not repeated here; what this design asks of
  the room is unchanged.

### 11.2 The monkey

<a id="monkey"></a>

`test/shared-serve-monkey.test.ts` over `test/monkey/shared-serve.ts`, in the fast list. No process, no file, no
socket. Replay: `SEED=2401 STEPS=400 node scripts/tests.ts fast test/shared-serve-monkey.test.ts`.

**What it walks.** A reference machine of this design, **not the product**: three agents, two projects with a file
each, serves that start in a race and die, calls with ids on their way through a serve, operations that read and
write in two steps so that a direct write or a death can fall between, direct writes in two steps, notices that
come or do not, the preview and the room. It puts the two models in one walk: an edit through MOGA and a write
with the agent's own tools to the same file, across a serve's death.

**Steps** (18), each mapped to the models' actions in the file's `ACTIONS` table: `start`, `race`, `crash`,
`connect`, `cut`, `use`, `call`, `again`, `read`, `write`, `answer`, `begin`, `end` (one in four leaves a file
that does not parse), `name`, `look`, `show`, `send`, `lock` (git takes its lock or gives it back; the model has
only a lock that stays).

**Rules after every step**: `OneServe`, `AppliedOnce`, `Truthful`, `OwnProject`, `RightProject`, `NeverHalf`,
`Recorded`, `Sound`, `Honest`, `NoSilentOverwrite`; and at the end of the walk, left alone (a serve started if
none lives, every file looked at twice, shown and sent), `Caught`.

**Negative controls.** Each of the fourteen guards is turned off in turn (`oneLock`, `byId`, `commitFirst`,
`perSession`, `carried`, `poll`, `startLook`, `settled`, `keepBroken`, `parses`, `lockBound`, `oneSource`,
`noGuess`, `compare`); the monkey must find the
rule that guard is for within 2,000 walks of 150 steps, the shrunk walk must still break it, be at most 20 steps,
and not break the design.

**Run** (2026-12-22, Node 26.14, Windows 11): 16 tests pass with the default seed and seeds 1, 5, 42, 999, 31337,
123456, and with `SEED=7 STEPS=20000`. Shortest walks for a guard off: `byId`:
`start, connect, call, cut, connect, read, again, write, read, write` (the call is made by the serve that still
has it and again when it is sent again); `commitFirst`: `start, connect, call, answer, crash`; `carried`:
`start, connect, call, cut, connect, read, use, write`; `compare`:
`start, connect, call, read, begin, end, write` (a direct write lands between an operation's read and its write);
`keepBroken`: `begin, end` (the file left does not parse and no version has it); `parses`: `begin, end` (it is
recorded and then shown); `lockBound`: `begin, lock, end` (the lock is never given back and the content never
taken).

**What it does not say**: anything about the product, and anything about time.

**On real processes**: `test/forward-monkey.test.ts` (in the fast list; `SEED=7 STEPS=100` replays). Two `moga mcp` on one
project send edits, notes and reads, up to four at once, while the serve is killed at a random moment or at a random one of its
own writes, starting included, or hands over to a newer MOGA, at times while a conversation of MOGA's own is
answering, whose agent's calls all have to be taken. Each call is answered once; each edit and note is there
once, and each edit is one version; the files are the last version's. It found that a note, which the history does not
keep, was made twice, and that a call whose project was converted first was taken for made. No editor writes beside
them in it: that is `PutBack` and the watch's tests.

### 11.3 From requirement to check

| Requirement                    | Rule                                         | Model                                                           | Monkey                                                                     | Gap                                                                                                                                                 |
| ------------------------------ | -------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| FR6.6.1 there once             | `OneServe`, `NoneDropped`, `Served`          | `Serve`, `Leave`; `TwoServes`, `LockFirst`, `LeaveTwoSteps`     | guard `oneLock`; `race`                                                    | the time it waits before it leaves, and the handover: `test/shared-serve.test.ts` and, from a seed, `test/serve-leave-monkey.test.ts`, in no model  |
| FR6.6.2 its own place          | `OwnProject`, `RightProject`                 | `Serve`; `OneProject`, `ByCurrent`                              | guards `perSession`, `carried`                                             | the shared renderer's count of users: no model                                                                                                      |
| FR6.6.3 not lost, not twice    | `AppliedOnce`, `Truthful`, `Done`            | `Serve`; `SentAgain`, `AnswerFirst`                             | guards `byId`, `commitFirst`; `crash`, `cut`                               | an operation cut off between its writes (rule 6): `PutBack`, and `test/forward-monkey.test.ts` on real processes                                    |
| FR6.6.4 the door, versions     | —                                            | —                                                               | —                                                                          | `test/serve-key.test.ts` makes up requests from a seed; a key has no order of steps to model; versions are in the broker's monkey only as a pattern |
| FR6.6.5 work beside            | —                                            | —                                                               | —                                                                          | **no model**; `test/server-unblocked.test.ts` runs each kind of operation and finds a program waited for                                            |
| FR1.11 every change known      | `Caught`                                     | `Watch`; `NotifyOnly`, `NoStartLook`, `DropBroken`, `StaleLock` | guards `poll`, `startLook`, `keepBroken`, `lockBound`; `Caught` at the end | many files at once, a removal, a rename: **no model**; the lock's ten seconds are one look                                                          |
| FR1.11.1 only when complete    | `NeverHalf`, `Sound`                         | `Watch`; `TakeHalf`, `ShowBroken`                               | guards `settled`, `parses`                                                 | settled is one bit; settling times are measurements                                                                                                 |
| FR1.11.2 the same content      | `Recorded`                                   | `Watch`; `SeparateReads`                                        | guard `oneSource`                                                          | the frames' part (names by content) is [frame-supply.md](./frame-supply.md)'s `CacheSound`                                                          |
| FR1.11.3 named when known      | `Honest`                                     | `Watch`; `NextCallerClaims`                                     | guard `noGuess`; `name`                                                    | —                                                                                                                                                   |
| FR1.11.4 never replaced unseen | `NoSilentOverwrite`; `Kept` **not** promised | `Watch`; `BlindWrite`; `EveryWrite`                             | guard `compare`                                                            | the instant between comparing and renaming: cannot be closed, [§7.6](#bounds)                                                                       |
| FR17.1 in the room             | —                                            | `formal/sync` (unchanged)                                       | `send` gives the room what was recorded                                    | a room joined by a serve an agent started: nothing new to model, a product test when built                                                          |

## 12. Getting there

<a id="steps"></a>

Step 3 comes before the broker ([frame-supply.md](./frame-supply.md) step 4a, #2102), which runs in the serve and
needs one that is found and is nobody's child; steps 4 and 5 come after it. Each step leaves the product working.

| Step | What                                                                                                                                                                                                                                                   | Closes                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| 1    | **The watch** in today's `moga serve`: one look per open project from `live-stamps.ts`, given to the preview's events, the history and live sync; broken versions kept from the preview and the room; the bound on a git lock; the comparison at start | S2, S6; FR1.11, FR1.11.1–2 |
| 2    | **Named or outside**: a Studio chat's tool calls name what they wrote; an outside agent's direct edits are outside; the next caller no longer takes everything; compare before replace                                                                 | S1; FR1.11.3–4             |
| 3    | **Finding**: the lock and `serve.json`; a serve that is nobody's child; the app finds it by the file and checks its version                                                                                                                            | S5; FR6.6.1                |
| 4    | **The door and sessions**: the channel, the secret, a session's own project, shared project state with a count                                                                                                                                         | S3; FR6.6.2, FR6.6.4       |
| 5    | **Calls by id** in the history; **`moga mcp` forwards**; coming back after a loss; an operation's note on disk ([§4](#loss) rule 6)                                                                                                                    | FR6.6.3                    |
| 6    | **Work beside**: no `spawnSync` on the serving thread, a turn per session, the widened test                                                                                                                                                            | S4; FR6.6.5                |
| 6a   | **The tray** ([§3](#tray)): closing the last window while an export, an agent or a room needs the serve unloads the interface and keeps the work; after step 3                                                                                         | —                          |
| 7    | **The record**: FR6.6, FR1.11, FR17.1 into `design/axioms.json`; `sync.md` brought up to date                                                                                                                                                          | —                          |

**Step 1 as built** (2026-12-22, #2442): `ops/project-watch.ts`, used by `moga serve` for every project it has open
(`keepWatching`), by `/api/events` and by live sync (`ops/live-sync.ts` `host.watch`). The browser tab has no
program beside it that writes its files, and keeps its own. The watch says what a
person has to know (`trouble`): a file that does not parse, and a git lock left behind. The Studio says each once, and
takes the notice away when it is over (`studio/features/outside-notice.ts`, #2447). Its button gives each file that does
not parse its last version that does (`restore_whole`, `ops/history-whole.ts`): the other files of the same commit stay
as they are, and a new file that never parsed has no such version and is left alone, as MOGA does not remove what someone
wrote. A composition open in the tab in front says itself why it does not compile. Left of [§7.2](#written): a removal and a new
file with the same content are in one commit, not shown as a rename.

**Step 2 as built** (2026-12-22, #2446): the author is one MOGA saw write.

- **Named.** MOGA sees the file tools of a Studio chat's agent, and its turn names each write as it is made
  (`nameChanges`, `ops/history-names.ts`): what nobody has recorded is the turn's own commit; what a look took first,
  as made outside, is named after. The log is only ever added to, so that is a line of its own (`Commit.names`) which
  reading folds into the commit it is about (`named`, `core/history.ts`): whole, the version is the turn's in its
  place and under its id; in part, it is two versions, what nobody named and then the turn's. A change another agent
  or an operation made is never taken. What the agent's shell commands change is known to be the turn's only when
  MOGA runs the shell itself; from a coding agent's own shell it is outside.
- **Outside.** Everything else, an outside agent's own edits among it, is recorded as made outside, with the agents
  connected then beside it (`Commit.beside`). Nothing is held back while an agent works, as step 1 did.
- **Compared.** An operation compares before each rename and runs again once on a file written meanwhile, then
  fails with `history/changed_meanwhile`. It compares only under the project's lock.
- **A version that does not parse** is said once to each connected agent, in its next answer (`broken`). What the
  compiler refuses in a file it wrote an outside agent asks for itself, with `lint`; that answer also says how many
  notes have news for it.

In a room, a change sent before it is named reaches the other copies as made outside, and stays so there.

**Step 3 as built** (2026-12-23, #2501): one serve for a MOGA home, found by its file and nobody's child.

- **Held and found** (`ops/shared-serve.ts`): `serve.lock` is a lock of the kind live sync takes for a folder (`ops/process-lock.ts`,
  a SQLite reservation the system drops with the process); `serve.json` is written once the serve listens. They lie in a
  folder of their own because NSH lets an app read folders, not single files, and the home also holds the Hub's session. Whoever reads it asks
  the address (`GET /api/serve`) and takes the answer only from the pid and start time the file names, so another
  program on that port is not taken for a serve. None of this knows the broker, which can use the same lock.
- **Started**: `moga serve --background` finds the serve or starts one in a session of its own (on Windows with a hidden
  console of its own), waits until it answers, prints the address and ends. The app runs that through `moga-native`
  (`Outside`), because on Windows all that NSH's `process.spawn` starts is in a job that ends with the app.
  It is started with half of V8's default young generation, which it would otherwise keep nearly empty after each burst
  of work (`serveArgs`, #2526). The serve gets no output of its starter's to hold, or whoever reads the app's would
  wait for the serve to end; it writes `<home>/serve/serve.log` itself once it has the lock, so those that lost it leave
  the log alone.
  In a package the starter reads only what that takes (`cli/packaged.ts`): loading all of MOGA twice, once to look and
  once to serve, was most of the wait (#2788). The serve itself runs from the code V8 compiled last time, kept in
  `<home>/compiled/<build>` for the last three builds (`cli/compiled.ts`); any of it can be deleted at any time.
  On Windows the app starts the serve itself when no serve answers (`startDirectly`, `Outside.start`): the starter and
  the PowerShell that gives the serve its console took about a second of the first opening, and there no shell is
  needed for the person's PATH. It does not look at the lock first. A serve that finds the lock held ends, and the app
  then asks the starter, which finds the other one or says why none starts (`Direct` in `Leave.tla`). An older serve
  that has to hand over is the starter's from the beginning.
  On an RTX 3090 computer the whole picture came after 1.97 s instead of 2.67 s (medians of five).
  A serve that was killed, or went down with the computer, leaves its file. Its process is looked for before its address
  is asked, because Windows takes two seconds to refuse a connection nobody listens for.
- **A `moga serve` typed in a terminal** is the home's serve if there is none, runs in that terminal and stays until it is
  stopped: a person is using it. With one running, it opens its project there, prints the address, and ends.
- **The app** says it is there by a stream it holds open (`GET /api/serve/app`), not by a message when it quits: the
  stream also ends when the app is killed. The serve says something on it, and on
  the live updates (`/api/events`), every 15 seconds (`server/stream.ts`), because on macOS the app's `fetch` gives up on
  an answer that has been silent for a minute (NSURLSession's default). When the serve goes first, the app finds or
  starts the next one. An app that could start none (a build from source carries none, or its own failed) looks every
  two seconds for one started beside it, on any port. An address set by hand in Settings is used as it is while it
  answers.
- **Leaving** (`server/shared-serve.ts`): what is unsent counts only while the room can still take it, not when the room
  refused it, is only read, or was given up after ten minutes offline ([sync.md](./sync.md#reconnect)); it is found
  again at the next start.
- **Handing over** (`POST /api/serve/handover`, from a newer version only): the old serve takes no new job, ends after
  the calls and jobs it has, and the new one starts. The app says that it waits for an older MOGA. A turn of MOGA's own
  that is running is such a job, so its agent's calls, and the renders they start, are taken until the turn ends: sent
  to the next serve, they would wait for one that waits for them. An agent from outside goes to the next serve; when
  that takes more than a minute, it is told how many jobs the old one still finishes.

**Steps 4 and 5 as built** (2026-12-24, #2575): agents work in the one serve.

- **The forwarder** (`mcp/forward.ts`): `cli/moga.ts` loads it alone for `moga mcp`, in the packages too
  (`scripts/bundle.ts` splits what is imported when used), and `test/agent-surface.test.ts` fails when it reaches more than finding the serve needs.
  It keeps each request until its answer came. A serve that was killed as it started, saying nothing, is started once
  more; after that, or after a minute, what waits is answered with the reason.
- **The door** (`mcp/door.ts`, `mcp/channel.ts`): a socket in `<home>/serve`, a folder only the user can open; on Windows
  a pipe with a random name that only `serve.json` tells. So this way in needs no secret. A session keeps its project and
  the answers nobody has got yet for a minute after its connection ends; a connection that comes back within it is
  given them, and nothing is made again.
- **Calls by id**: the session and the request's number (`Context.call`, `Commit.call`). A call that was first sent to another
  serve says so, with the project it was for. One that is in the history is answered with its versions and not made. One
  that is no change to the project and cannot be made twice (a download, a transcription) is answered that its result
  is not known.
- **Put back** (`ops/history-note.ts`): what an agent's operation writes is noted beside undo's record before each file
  is replaced. Whoever takes the project's lock next puts it back, unless the operation was done: its commit is there,
  or, for what the history does not keep (feedback), its call is in the list of those made. Files an operation deletes or
  copies in are not noted. An operation of a person's has no call that is made again, so what a crash left of it stays and
  is recorded as made outside MOGA (#2046, [sync.md](./sync.md)).
- **Who is at work** is known in one place, so an agent is told of every other on the project; the request files a
  separate `moga mcp` left for the Studio are gone.

- **The key** (`server/serve-key.ts`, #2410): every HTTP address the serve gives out has it in front of the path,
  `http://127.0.0.1:<port>/k/<key>/…`, so whatever is built from the address carries it: the app's calls, the stage's
  files, `/p/<id>/mcp`, a page's own links. A request without it is refused, with how to get the address. It is made
  once for a MOGA home and kept (`<home>/serve/key`, readable by the user alone), not made at each start: a serve leaves
  when nobody uses it, and an address pasted into an agent's settings must work again the next time. Only what MOGA ships,
  the engine's build, faces and libraries, is answered without it, as scripts name it from the root of the origin. The
  rule about web pages (`ops/local-guard.ts`) stays as it was: a composition's page can read the address it runs
  at, and still reaches only what draws it.

After a serve was killed in the middle of a change, the next change waits up to ten seconds for the project's lock to
count as left (`ops/history-lock.ts`).

**Steps 6 and 7 as built** (2026-12-24, #2410), but for the turn per session:

- **No operation waits on the serving thread for a program** (`ops/run-beside.ts`, `ffmpegBeside` in `ops/ffmpeg.ts`):
  the sound of an export or of `export_sound` (mix, encode, counting its pictures), its loudness, the check of a file
  that was rendered, the conversion of a JSON composition for the preview with its check, goldens, a comparison, a frame
  of a reference, a search for media, a linked codebase's listing, a project on its way to the Trash and the first
  download of Chromium. Two that convert into one folder go one after the other, and each reads what it made before the
  next; a project on its way to the Trash is opened by nobody.
- `test/server-unblocked.test.ts` runs each of these kinds and fails when a program was started with a call that waits.
  It does not time them: a turn longer than a frame depends on the machine. A large file read or parsed in place is
  not found by it.
- **Left on the thread, short and rare**: whether ffmpeg is there (once in a process), a key from the system's keychain
  (once for each, `agent/secrets.ts`), macOS's free memory (at most once a second, `ops/memory.ts`), and the listing of
  a codebase an old chat message mentions that was not listed since the serve started.
- **The turn per session is not built.** Renders are not in a queue today: each starts at once and shares the cores and
  the memory. A render waiting for its turn would draw the files as they are when it starts, and `render` promises the
  composition as it was when it was called, so its sources have to be kept first. The queue is the resources plan's
  ([resources.md](./resources.md#plan), `ops/proxy-jobs.ts`), which the broker takes over.
- **The record**: FR6.6, FR1.11 and FR17.1 with their children are in `design/axioms.json`, and [sync.md](./sync.md)
  says what a session on a project does to its room.

Steps 1 and 2 need no shared serve and are worth having by themselves: they are what "the server notices a direct
edit" asks, for the serve there is today. Steps 3–5 are the sharing. A `moga mcp` of a version before step 5 goes
on working in its own process beside a shared serve: its edits are safe under the project's lock, it is refused a
second place in a room, and its direct edits are seen by the watch like any outside change.

**Step 6a as built** (2026-12-24, #2419): closing the last window.

- **The rule** (`studio/features/last-window.ts`): the serve says what it is used for (`GET /api/serve/work`: agents
  connected, jobs, projects with unsent changes), the app knows its own exports. A reply, a transcription or a download
  under way keeps the app as an agent does. It looks every two seconds, and quits once nothing is left. A serve that
  does not answer for thirty seconds counts as nothing to wait for: its work goes on without the app anyway.
- **Exports**: the app gives its videos to the serve one after another, so the ones waiting need the app. A window's
  exports keep its state after it closes (`retainForWork`, `studio/scope.ts`); before, those still waiting were lost
  with it, whichever window it was. The list of videos is the app's, not a window's (`studio/features/export.tsx`): a
  window opened again on the project shows those still being made, with their progress and stop button, and those done.
- **The tray** (`studio/features/tray.tsx`): the videos left and how far the one being made is, open, stop exporting,
  quit. Quitting there asks first while videos are left. Opening comes back on the project of the window closed last.
  Launching MOGA again on Windows or Linux does the same (`singleInstance`), which is the way back on a desktop that
  shows no tray icon (GNOME). On a Mac the Dock's icon opens a window again.
- **Checked by** `formal/shared-serve/Tray.tla` (no video lost, no quitting under a window, and it does end; both guards
  turned off are found), `test/last-window-monkey.test.ts` (that and the person's answers, a silent serve and the Mac)
  and `studio/test/tray.test.tsx`, `tray-agent.test.tsx` on the app.
