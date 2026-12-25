------------------------------ MODULE ReadFrom ------------------------------
(***************************************************************************)
(* A clip read from its original or from a proxy of it (#2898): the two    *)
(* are different pictures, and what the preview keeps is named by the one  *)
(* it was drawn from. It stands for engine/src/media/reading.rs, moving.rs *)
(* and `Stage::render` of studio/ext/moga-native/src/stage.rs. Two         *)
(* elements draw the clip, each with a reader of its own. A proxy made or  *)
(* chosen moves them one at a time while the preview rests; a file is told *)
(* before a frame is drawn, and the frame looked for and kept by it.       *)
(*                                                                         *)
(*  Named      a kept frame's name says which file it was read from        *)
(*  WholeOnly  a frame drawn from another file than told is not kept       *)
(*  TakenUp    the next frame goes by what the last one was read from      *)
(*                                                                         *)
(* Outside this model: which file is chosen (`proxy.rs`), and a file       *)
(* replaced under its name (FileVersions.tla).                             *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Elements, Read, Changes, Named, WholeOnly, TakenUp

VARIABLES
  pick,     \* the file a reader opened now would take
  asked,    \* the pick as a load found it, its film not open yet, or "none"
  reads,    \* the file each element's reader reads
  told,     \* the file the clip is told to be read from
  kept,     \* the picture kept under each name
  shown,    \* the last picture shown
  changes

vars == <<pick, asked, reads, told, kept, shown, changes>>

Name(file) == IF Named THEN file ELSE "clip"
Names == {Name(f) : f \in Read}
\* What a frame drawn now shows: the file each element is read from.
Drawn == {reads[e] : e \in Elements}

Init ==
  /\ pick \in Read /\ asked = "none"
  /\ reads = [e \in Elements |-> pick] /\ told = pick
  /\ kept = [n \in Names |-> {}] /\ shown = {} /\ changes = 0

\* A proxy is made, deleted or chosen.
Choose(f) ==
  /\ changes < Changes /\ f # pick
  /\ changes' = changes + 1 /\ pick' = f
  /\ UNCHANGED <<asked, reads, told, kept, shown>>

\* The film loaded anew finds the files on the loader's thread, and its readers choose for themselves later.
Load ==
  /\ changes < Changes /\ asked = "none"
  /\ changes' = changes + 1 /\ asked' = pick
  /\ UNCHANGED <<pick, reads, told, kept, shown>>

Open ==
  /\ asked # "none" /\ asked' = "none" /\ told' = asked
  /\ reads' = [e \in Elements |-> pick]
  /\ UNCHANGED <<pick, kept, shown, changes>>

Move(e) ==
  /\ reads[e] # pick /\ reads' = [reads EXCEPT ![e] = pick]
  /\ UNCHANGED <<pick, asked, told, kept, shown, changes>>

Found == kept[Name(told)] # {}

Show ==
  /\ Found /\ shown' = kept[Name(told)]
  /\ UNCHANGED <<pick, asked, reads, told, kept, changes>>

Draw ==
  /\ ~Found /\ shown' = Drawn
  /\ kept' = IF WholeOnly => Drawn = {told} THEN [kept EXCEPT ![Name(told)] = Drawn] ELSE kept
  /\ told' = IF TakenUp /\ \E f \in Read : Drawn = {f} THEN CHOOSE f \in Read : Drawn = {f} ELSE told
  /\ UNCHANGED <<pick, asked, reads, changes>>

Next == (\E f \in Read : Choose(f)) \/ Load \/ Open \/ (\E e \in Elements : Move(e)) \/ Show \/ Draw

Spec == Init /\ [][Next]_vars /\ WF_vars(Open) /\ WF_vars(Draw) /\ \A e \in Elements : WF_vars(Move(e))

\* A frame found is one of the file told, whatever was read before.
FoundIsTold == Found => kept[Name(told)] = {told}
\* Once nothing changes, the frame comes to be kept rather than drawn again and again.
ComesToBeKept == <>[]Found
=============================================================================
