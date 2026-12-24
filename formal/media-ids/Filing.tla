------------------------------- MODULE Filing -------------------------------
(***************************************************************************)
(* A file one device moves while another files it in a library folder or   *)
(* tags it (ops/organize.ts, library/folders.json, #2561). Each entry of   *)
(* the library's index goes to the room on its own. One change of a        *)
(* copy's is on its way at a time; the room tells both copies in one order. *)
(*                                                                         *)
(* Kept: once all is quiet, the file is in the folder it was filed in, on  *)
(* every device and in the room, wherever it was moved.                    *)
(*                                                                         *)
(* ById: the entry is kept by the file's id. Without it, by its path: the  *)
(* move takes the entry along as its own device knows it.                  *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANT ById

Dev == {"a", "b"}
Paths == 1..3                       \* 1: where the file is at first
At == 11                            \* the path its id names
Id == 12                            \* the entry by its id; a path is the key of an entry by path
Keys == {At, Id} \cup Paths
None == 0  Before == 5  Filed == 6  \* folders
Same == 9                           \* in a change: nothing said of this
Key(p) == IF ById THEN Id ELSE p[At]
Start(f) == [[k \in Keys |-> None] EXCEPT ![At] = 1, ![IF ById THEN Id ELSE 1] = f]
Nothing == [k \in Keys |-> Same]
Over(p, c) == [k \in Keys |-> IF c[k] = Same THEN p[k] ELSE c[k]]
Diff(p, q) == [k \in Keys |-> IF p[k] = q[k] THEN Same ELSE q[k]]

VARIABLES room, shadow, disk, flight, up, down, filed
vars == <<room, shadow, disk, flight, up, down, filed>>

Init == \E f \in {None, Before} :
  /\ room = Start(f) /\ shadow = [d \in Dev |-> Start(f)] /\ disk = [d \in Dev |-> Start(f)]
  /\ flight = [d \in Dev |-> Nothing] /\ up = [d \in Dev |-> FALSE] /\ down = [d \in Dev |-> <<>>]
  /\ filed = FALSE

Move == \E q \in Paths : LET p == disk["a"] old == p[At] IN
  /\ q > old
  /\ disk' = [disk EXCEPT !["a"] = IF ById THEN [p EXCEPT ![At] = q] ELSE [p EXCEPT ![At] = q, ![q] = p[old], ![old] = None]]
  /\ UNCHANGED <<room, shadow, flight, up, down, filed>>

File == /\ ~filed /\ filed' = TRUE
        /\ disk' = [disk EXCEPT !["b"][Key(disk["b"])] = Filed]
        /\ UNCHANGED <<room, shadow, flight, up, down>>

Send(d) == /\ flight[d] = Nothing /\ disk[d] # shadow[d]
           /\ flight' = [flight EXCEPT ![d] = Diff(shadow[d], disk[d])]
           /\ up' = [up EXCEPT ![d] = TRUE]
           /\ UNCHANGED <<room, shadow, disk, down, filed>>

Take(d) == /\ up[d]
           /\ LET r == Over(room, flight[d]) IN
              /\ room' = r
              /\ down' = [e \in Dev |-> Append(down[e], [by |-> d, proj |-> r])]
           /\ up' = [up EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<shadow, disk, flight, filed>>

Hear(d) ==
  /\ down[d] # <<>>
  /\ LET m == Head(down[d])
         mine == Diff(Over(shadow[d], flight[d]), disk[d])   \* changed here since its change on its way
         on == IF m.by = d THEN m.proj ELSE Over(m.proj, flight[d])
     IN /\ disk' = [disk EXCEPT ![d] = Over(on, mine)]
        /\ shadow' = [shadow EXCEPT ![d] = m.proj]
        /\ flight' = IF m.by = d THEN [flight EXCEPT ![d] = Nothing] ELSE flight
  /\ down' = [down EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED <<room, up, filed>>

Next == Move \/ File \/ \E d \in Dev : Send(d) \/ Take(d) \/ Hear(d)
Spec == Init /\ [][Next]_vars

Quiet == \A d \in Dev : flight[d] = Nothing /\ down[d] = <<>> /\ disk[d] = shadow[d]
Projects == {room, disk["a"], disk["b"]}
Kept == Quiet /\ filed => \A p \in Projects : p[Key(p)] = Filed
Agree == Quiet => disk["a"] = room /\ disk["b"] = room
=============================================================================
