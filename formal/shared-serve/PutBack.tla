------------------------------- MODULE PutBack -------------------------------
(***************************************************************************)
(* An agent's operation that writes two files, in a serve that can die     *)
(* between any two of its steps (docs/decisions/shared-serve.md#loss, rule *)
(* 6; ops/history-note.ts, ops/history.ts). The agent was not answered, so *)
(* its call is made again by the next serve (Serve.tla), which first puts  *)
(* back what the lost one had written. Meanwhile a program that takes no   *)
(* lock may write either file, once: it adds its own to what it read.      *)
(*                                                                         *)
(* A file is what went into it: how many times the operation did (n), and  *)
(* whether the program did (x).                                            *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Once the operation is done, each file has it once (Whole). One the  *)
(*     program wrote on top of a half made operation is not put back, as   *)
(*     that would lose the program's: it can have it twice (mixed).        *)
(*  2. What the program wrote stays (OutsideKept).                         *)
(*  3. The operation is in the end done and the agent told (Told).         *)
(*                                                                         *)
(* Switches, each one guard turned off:                                    *)
(*  NoteFirst   a write is noted before it is made, not after              *)
(*  AskDone     nothing is put back once the operation is done             *)
(*  OnlyOwn     a file is put back only while it holds what was written    *)
(*              there                                                      *)
(*                                                                         *)
(* Left out: a write between the operation's look at a file and its rename *)
(* (Watch.tla NoSilentOverwrite), power cuts, and files an operation       *)
(* deletes or copies in, which are not noted.                              *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Crashes, NoteFirst, AskDone, OnlyOwn

F == {"f", "g"}
Content == [n : 0..3, x : BOOLEAN]
None == [n |-> 9, x |-> FALSE]

VARIABLES file, note, wrote, done, pc, crashed, outside, mixed

vars == <<file, note, wrote, done, pc, crashed, outside, mixed>>

Init ==
  /\ file = [f \in F |-> [n |-> 0, x |-> FALSE]]
  \* what each noted file held before
  /\ note = [f \in F |-> None]
  \* what this run of the operation wrote so far
  /\ wrote = {}
  /\ done = FALSE
  /\ pc = "run"
  /\ crashed = 0
  /\ outside = {}
  /\ mixed = {}

With(c) == [c EXCEPT !.n = @ + 1]

Note(f) ==
  /\ pc = "run" /\ ~done
  /\ note[f] = None
  /\ IF NoteFirst THEN f \notin wrote ELSE f \in wrote
  /\ note' = [note EXCEPT ![f] = IF NoteFirst THEN file[f] ELSE [file[f] EXCEPT !.n = @ - 1]]
  /\ UNCHANGED <<file, wrote, done, pc, crashed, outside, mixed>>

(* The operation looks at the file again as it replaces it: one that      *)
(* changed since is noted anew.                                            *)
Write(f) ==
  /\ pc = "run" /\ ~done
  /\ f \notin wrote
  /\ file[f].n < 3
  /\ NoteFirst => note[f] = file[f]
  /\ file' = [file EXCEPT ![f] = With(@)]
  /\ wrote' = wrote \cup {f}
  /\ UNCHANGED <<note, done, pc, crashed, outside, mixed>>

Again(f) ==
  /\ pc = "run" /\ ~done
  /\ NoteFirst
  /\ f \notin wrote
  /\ note[f] # None /\ note[f] # file[f]
  /\ note' = [note EXCEPT ![f] = file[f]]
  /\ UNCHANGED <<file, wrote, done, pc, crashed, outside, mixed>>

(* Its commit, or its call in the list of those made. *)
Finish ==
  /\ pc = "run" /\ ~done
  /\ wrote = F
  /\ \A f \in F : note[f] # None
  /\ done' = TRUE
  /\ UNCHANGED <<file, note, wrote, pc, crashed, outside, mixed>>

(* The note is dropped, then the agent told. *)
Drop ==
  /\ pc = "run" /\ done
  /\ note' = [f \in F |-> None]
  /\ pc' = "told"
  /\ UNCHANGED <<file, wrote, done, crashed, outside, mixed>>

Crash ==
  /\ pc \in {"run", "back"}
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ pc' = "dead"
  /\ UNCHANGED <<file, note, wrote, done, outside, mixed>>

Start ==
  /\ pc = "dead"
  /\ pc' = "back"
  /\ UNCHANGED <<file, note, wrote, done, crashed, outside, mixed>>

(* One file put back; a serve that dies here leaves the rest to the next. *)
PutBack(f) ==
  /\ pc = "back"
  /\ AskDone => ~done
  /\ note[f] # None
  /\ IF OnlyOwn THEN file[f] = With(note[f]) ELSE file[f] # note[f]
  /\ file' = [file EXCEPT ![f] = note[f]]
  /\ UNCHANGED <<note, wrote, done, pc, crashed, outside, mixed>>

(* Nothing is left to put back: the call that comes again is made, or     *)
(* answered as made.                                                       *)
Ready ==
  /\ pc = "back"
  /\ \A f \in F : ~ENABLED PutBack(f)
  /\ note' = [f \in F |-> None]
  /\ wrote' = IF done THEN wrote ELSE {}
  /\ pc' = IF done THEN "told" ELSE "run"
  /\ UNCHANGED <<file, done, crashed, outside, mixed>>

Outside(f) ==
  /\ f \notin outside
  /\ outside' = outside \cup {f}
  /\ file' = [file EXCEPT ![f].x = TRUE]
  /\ mixed' = IF ~done /\ file[f].n > 0 THEN mixed \cup {f} ELSE mixed
  /\ UNCHANGED <<note, wrote, done, pc, crashed>>

Next ==
  \/ Finish \/ Drop \/ Crash \/ Start \/ Ready
  \/ \E f \in F : Note(f) \/ Write(f) \/ Again(f) \/ PutBack(f) \/ Outside(f)

Fair ==
  /\ WF_vars(Finish) /\ WF_vars(Drop) /\ WF_vars(Start) /\ WF_vars(Ready)
  /\ \A f \in F : WF_vars(Note(f)) /\ WF_vars(Write(f)) /\ WF_vars(Again(f)) /\ WF_vars(PutBack(f))

Spec == Init /\ [][Next]_vars /\ Fair

Whole == done => \A f \in F \ mixed : file[f].n = 1

OutsideKept == \A f \in outside : file[f].x

Told == <>(pc = "told")
=============================================================================
