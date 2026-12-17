------------------------------ MODULE MediaIds ------------------------------
(***************************************************************************)
(* Media ids across devices (ops/media-ids.ts idOf, newId): a file brought *)
(* into a project gets an id made from its name's stem (cat.png: cat, then *)
(* cat-2), kept in library/media.json, which live sync merges per property *)
(* (ops/sync-kinds.ts, core/sync-patch.ts): two copies that set the same   *)
(* key, the room keeps one. A message, a note's chip or a layer names the  *)
(* file by that id (media:cat, #1781).                                     *)
(*                                                                         *)
(* Two devices, each bringing in a file whose name has the same stem (a    *)
(* cat.png dropped in a note on one, another cat.png into the 反馈 folder  *)
(* on the other) before either has heard of the other's. Each then names   *)
(* its own in a note. The room delivers in either order.                   *)
(*                                                                         *)
(* The promise (ChipKeepsFile): once both copies have everything, each     *)
(* note's id names the file it was written about, on both copies.          *)
(*                                                                         *)
(* Switch: Unique (the fix) gives an id no other copy can give: the stem   *)
(* and a part of this device's own (or the file's hash).                   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Unique

Dev == {"a", "b"}
Other(d) == IF d = "a" THEN "b" ELSE "a"

VARIABLES
  table,   \* each copy's media.json: [dev -> function id -> file]
  notes,   \* each copy's notes: [dev -> set of <<id, file it was written about>>]
  queue,   \* what each copy sent and the other has not applied: [dev -> sequence of messages]
  did      \* which devices have brought their file in

vars == <<table, notes, queue, did>>

Ids == {"cat", "cat-a", "cat-b"}
Empty == [i \in {} |-> "none"]

Init == /\ table = [d \in Dev |-> Empty] /\ notes = [d \in Dev |-> {}] /\ queue = [d \in Dev |-> <<>>] /\ did = {}

NewId(d) == IF Unique THEN "cat-" \o d ELSE "cat"

\* bring in this device's file (its own, "file-<d>") and write a note naming it, one step as the Studio does
Bring(d) ==
  /\ d \notin did
  /\ LET id == IF ~Unique /\ "cat" \in DOMAIN table[d] THEN "cat-2" ELSE NewId(d)
         t == [i \in DOMAIN table[d] \cup {id} |-> IF i = id THEN "file-" \o d ELSE table[d][i]]
     IN /\ table' = [table EXCEPT ![d] = t]
        /\ notes' = [notes EXCEPT ![d] = @ \cup {<<id, "file-" \o d>>}]
        /\ queue' = [queue EXCEPT ![d] = Append(@, <<"key", id, "file-" \o d>>) \o <<<<"note", id, "file-" \o d>>>>]
  /\ did' = did \cup {d}

\* the other copy applies the next message from d: a key overwrites what it held there (per property)
Deliver(d) ==
  /\ queue[d] # <<>>
  /\ LET m == Head(queue[d]) o == Other(d) IN
     IF m[1] = "key"
     THEN /\ table' = [table EXCEPT ![o] = [i \in DOMAIN @ \cup {m[2]} |-> IF i = m[2] THEN m[3] ELSE @[i]]]
          /\ UNCHANGED notes
     ELSE /\ notes' = [notes EXCEPT ![o] = @ \cup {<<m[2], m[3]>>}]
          /\ UNCHANGED table
  /\ queue' = [queue EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED did

Next == \E d \in Dev : Bring(d) \/ Deliver(d)
Spec == Init /\ [][Next]_vars

Settled == did = Dev /\ \A d \in Dev : queue[d] = <<>>
ChipKeepsFile == Settled => \A d \in Dev : \A n \in notes[d] : n[1] \in DOMAIN table[d] /\ table[d][n[1]] = n[2]
=============================================================================
