-------------------------------- MODULE Watch --------------------------------
(***************************************************************************)
(* A project file changed without MOGA, and what the shared `moga serve`   *)
(* makes of it (docs/decisions/shared-serve.md#watch). One file. Two       *)
(* agents write it with their own tools, each write in two steps (begun,   *)
(* then settled): one of a Studio chat, whose tool calls MOGA sees, and    *)
(* one outside, of which it sees only the file. An operation changes the   *)
(* file through the serve. The system may tell the serve of a write or     *)
(* not. The serve can die and start again. A settled content parses or     *)
(* does not: a tool that stopped half way and an agent that wrote a file   *)
(* wrong both leave one that does not.                                     *)
(* A `.git/index.lock` may lie in the project from the start and never go: *)
(* git died and left it.                                                   *)
(* Built in ops/project-watch.ts; naming a writer in ops/history-names.ts, *)
(* comparing before a replace in ops/history.ts (around).                  *)
(*                                                                         *)
(* A content is a number, new at every write. The history is what was      *)
(* recorded, each with who is said to have made it; the preview and the    *)
(* room hold the content they were last given.                             *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Nothing still being written is recorded, shown or sent (NeverHalf). *)
(*  2. What is shown or sent is in the history (Recorded), and it parses   *)
(*     (Sound): a settled content that does not parse is a version in the  *)
(*     history and nothing else.                                           *)
(*  3. A content is recorded under the chat's agent if it made it, or as   *)
(*     made outside: never under another, and never under the agent        *)
(*     outside, whatever is guessed of it (Honest).                        *)
(*  4. An operation never replaces a settled content the history does not  *)
(*     have (NoSilentOverwrite).                                           *)
(*  5. Left alone, the settled content on disk is recorded, and shown and  *)
(*     sent if it parses (Caught): with notices lost, across a serve that  *)
(*     was not running when the file was written, and with a git lock      *)
(*     nobody will ever take away.                                         *)
(*                                                                         *)
(* And one thing that is NOT promised, as a property the design itself     *)
(* breaks (EveryWrite.cfg): every settled content that was ever on disk is *)
(* in the history (Kept). Two writes between two looks leave the first     *)
(* unseen, and no watcher can get it back.                                 *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  Poll      the serve looks at the file's stamp on a timer, heard or not *)
(*  StartLook a serve that starts compares the file with the history       *)
(*  Settled   a content is taken only when it is no longer being written   *)
(*  KeepBroken a settled content that does not parse is recorded all the   *)
(*            same                                                         *)
(*  Parses    the preview and the room are given only what parses          *)
(*  LockBound a git lock holds a taking back for one look, not for ever    *)
(*  OneSource the preview and the room are given what was recorded         *)
(*  NoGuess   a writer nobody saw is recorded as outside                   *)
(*  Compare   an operation writes only over the content it read            *)
(*                                                                         *)
(* Left out: time (settling is one bit, and the seconds a git lock may     *)
(* hold a taking back are one look), a git lock that does go (it only      *)
(* delays), several files changed together, the bytes, and the             *)
(* instant between an operation's comparing and its rename, in which a     *)
(* write by a tool that takes no lock is lost and cannot be seen.          *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Writes, Crashes, Poll, StartLook, Settled, KeepBroken, Parses, LockBound,
          OneSource, NoGuess, Compare

\* a Studio chat's agent, and one outside MOGA
W == {"chat", "agent"}
Vals == 0..Writes
None == Writes + 1

VARIABLES disk, n, truth, ok, named, hist, stamp, alive, heard, preview, room,
          base, lost, crashed, lock, waited

vars == <<disk, n, truth, ok, named, hist, stamp, alive, heard, preview, room,
          base, lost, crashed, lock, waited>>

Rec(v, by) == [v |-> v, by |-> by]
Had == {r.v : r \in hist}

TypeOK ==
  /\ disk \in [v : Vals, settled : BOOLEAN, by : W \cup {"op", "start"}]
  /\ n \in Vals
  /\ truth \in [Vals -> W \cup {"op", "start", "none"}]
  /\ ok \subseteq Vals
  /\ named \subseteq Vals
  /\ hist \subseteq [v : Vals, by : W \cup {"op", "start", "outside"}]
  /\ stamp \in [v : Vals \cup {None}, settled : BOOLEAN]
  /\ alive \in BOOLEAN
  /\ heard \in BOOLEAN
  /\ preview \in Vals
  /\ room \in Vals
  /\ base \in Vals \cup {None}
  /\ lost \subseteq Vals
  /\ crashed \in 0..Crashes
  /\ lock \in BOOLEAN
  /\ waited \in BOOLEAN

Init ==
  /\ disk = [v |-> 0, settled |-> TRUE, by |-> "start"]
  /\ n = 0
  /\ truth = [v \in Vals |-> IF v = 0 THEN "start" ELSE "none"]
  /\ ok = {0}
  /\ named = {}
  /\ hist = {Rec(0, "start")}
  /\ stamp = [v |-> 0, settled |-> TRUE]
  /\ alive = TRUE
  /\ heard = FALSE
  /\ preview = 0
  /\ room = 0
  /\ base = None
  /\ lost = {}
  /\ crashed = 0
  /\ lock \in BOOLEAN
  /\ waited = FALSE

(* An agent's tool begins to write the file over. The system tells the    *)
(* serve, or does not.                                                     *)
Begin(w) ==
  /\ n < Writes
  /\ n' = n + 1
  /\ disk' = [v |-> n + 1, settled |-> FALSE, by |-> w]
  /\ heard' \in {heard, alive}
  /\ UNCHANGED <<truth, ok, named, hist, stamp, alive, preview, room, base, lost, crashed, lock, waited>>

(* The file is no longer written to: the tool is done, or it stopped half *)
(* way. What it left parses or does not.                                   *)
End(w) ==
  /\ disk.by = w
  /\ ~disk.settled
  /\ disk' = [disk EXCEPT !.settled = TRUE]
  /\ truth' = [truth EXCEPT ![disk.v] = w]
  /\ ok' \in {ok, ok \cup {disk.v}}
  /\ heard' \in {heard, alive}
  /\ UNCHANGED <<n, named, hist, stamp, alive, preview, room, base, lost, crashed, lock, waited>>

(* The chat's turn saw its agent's tool write the file: the content is     *)
(* named. Nobody can name what the agent outside wrote.                    *)
Name ==
  /\ disk.by = "chat"
  /\ disk.settled
  /\ disk.v \notin Had
  /\ named' = named \cup {disk.v}
  /\ UNCHANGED <<disk, n, truth, ok, hist, stamp, alive, heard, preview, room, base, lost, crashed, lock, waited>>

(* The serve looks at the file: because it heard, or because it is time.  *)
(* A content that is new and settled is recorded, under the chat's agent   *)
(* if named, whether or not it parses. While a git lock lies there the     *)
(* taking is put off, once: the look after it takes what is settled, lock  *)
(* or not.                                                                 *)
Look ==
  /\ alive
  /\ heard \/ Poll
  /\ heard' = FALSE
  /\ LET new  == (disk.v # stamp.v \/ disk.settled # stamp.settled) /\ disk.v \notin Had
         take == new /\ (Settled => disk.settled) /\ (KeepBroken \/ disk.v \in ok)
         hold == lock /\ ~(LockBound /\ waited)
     IN IF take /\ hold
          THEN /\ waited' = TRUE
               /\ UNCHANGED <<stamp, hist>>
          ELSE /\ waited' = FALSE
               /\ stamp' = [v |-> disk.v, settled |-> disk.settled]
               /\ IF take
                    THEN \E by \in (IF disk.v \in named THEN {disk.by}
                                    ELSE IF NoGuess THEN {"outside"} ELSE W) :
                           hist' = hist \cup {Rec(disk.v, by)}
                    ELSE UNCHANGED hist
  /\ UNCHANGED <<disk, n, truth, ok, named, alive, preview, room, base, lost, crashed, lock>>

(* What the preview and the room may be given of the file as it is now:   *)
(* what was recorded, and of that only what parses.                        *)
Given(was) ==
  IF ~OneSource THEN disk.v
  ELSE IF disk.v \in Had /\ (Parses => disk.v \in ok) THEN disk.v ELSE was

(* The preview draws again and the room is sent to. *)
Show ==
  /\ alive
  /\ preview' = Given(preview)
  /\ preview' # preview
  /\ UNCHANGED <<disk, n, truth, ok, named, hist, stamp, alive, heard, room, base, lost, crashed, lock, waited>>

Send ==
  /\ alive
  /\ room' = Given(room)
  /\ room' # room
  /\ UNCHANGED <<disk, n, truth, ok, named, hist, stamp, alive, heard, preview, base, lost, crashed, lock, waited>>

(* An operation reads the file under the project's lock; what was written *)
(* outside is recorded first, so it reads a content the history has. A     *)
(* file that does not parse is not read: the operation fails and says so.  *)
OpRead ==
  /\ alive
  /\ base = None
  /\ n < Writes
  /\ disk.settled
  /\ disk.v \in Had
  /\ disk.v \in ok
  /\ base' = disk.v
  /\ UNCHANGED <<disk, n, truth, ok, named, hist, stamp, alive, heard, preview, room, lost, crashed, lock, waited>>

(* It writes: beside the file, then renamed over it, with its commit. If  *)
(* the file is no longer what it read, it stops and is run again.          *)
OpWrite ==
  /\ alive
  /\ base # None
  /\ base' = None
  /\ IF Compare /\ disk.v # base
       THEN UNCHANGED <<disk, n, truth, ok, hist, stamp, lost>>
       ELSE /\ n' = n + 1
            /\ disk' = [v |-> n + 1, settled |-> TRUE, by |-> "op"]
            /\ truth' = [truth EXCEPT ![n + 1] = "op"]
            /\ ok' = ok \cup {n + 1}
            /\ hist' = hist \cup {Rec(n + 1, "op")}
            /\ stamp' = [v |-> n + 1, settled |-> TRUE]
            /\ lost' = IF disk.settled /\ disk.v \notin Had THEN lost \cup {disk.v} ELSE lost
  /\ UNCHANGED <<named, alive, heard, preview, room, crashed, lock, waited>>

(* The serve dies: what it heard, what it had read and how long it had    *)
(* waited for a lock are gone.                                             *)
Crash ==
  /\ alive
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ alive' = FALSE
  /\ heard' = FALSE
  /\ base' = None
  /\ waited' = FALSE
  /\ UNCHANGED <<disk, n, truth, ok, named, hist, stamp, preview, room, lost, lock>>

(* It starts: it compares the file with the history, or takes the file as *)
(* it is now for what it knows.                                            *)
Start ==
  /\ ~alive
  /\ alive' = TRUE
  /\ stamp' = IF StartLook THEN [v |-> None, settled |-> TRUE]
              ELSE [v |-> disk.v, settled |-> disk.settled]
  /\ UNCHANGED <<disk, n, truth, ok, named, hist, heard, preview, room, base, lost, crashed, lock, waited>>

Next ==
  \/ \E w \in W : Begin(w) \/ End(w)
  \/ Name \/ Look \/ Show \/ Send \/ OpRead \/ OpWrite \/ Crash \/ Start

Fair == WF_vars(Look) /\ WF_vars(Show) /\ WF_vars(Send) /\ WF_vars(Start) /\ WF_vars(OpWrite)

Spec == Init /\ [][Next]_vars /\ Fair

SettledOnce(v) == truth[v] # "none"

NeverHalf == \A v \in Had \cup {preview, room} : SettledOnce(v)

Recorded == preview \in Had /\ room \in Had

Sound == preview \in ok /\ room \in ok

Honest == \A r \in hist : r.by \in {truth[r.v], "outside"} \ {"agent"}

NoSilentOverwrite == lost = {}

Caught == <>[](disk.settled => /\ disk.v \in Had
                               /\ disk.v \in ok => (preview = disk.v /\ room = disk.v))

\* not promised: see the header
Kept == \A v \in Vals : SettledOnce(v) => (v \in Had \/ v = disk.v)
=============================================================================
