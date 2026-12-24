------------------------------ MODULE TwoMoves ------------------------------
(***************************************************************************)
(* Two devices that move one file at once, one of which then brings the    *)
(* same bytes in again where the file was, under an id of its own          *)
(* (core/sync-beside.ts placed, ops/live-beside.ts, #1802). A move is one  *)
(* change: the entry's new path, the bytes there, the old path gone. Only  *)
(* what differs from the project a copy last heard is in its change, so    *)
(* bytes moved away and brought in again say nothing of themselves.        *)
(* One change of a copy's is on its way at a time; the room tells both     *)
(* copies in one order.                                                    *)
(*                                                                         *)
(* Named: once all is quiet, each id's path has the file.                  *)
(* Once: and no other path has it, on any device or in the room.           *)
(*                                                                         *)
(* Switches: Drop (the later of two moves takes the earlier one's file     *)
(* with it), Spare (a move does not remove what another id names there),     *)
(* Again (a copy sends the bytes its new entry names once what it hears    *)
(* removes them).                                                          *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Drop, Spare, Again

Dev == {"a", "b"}
Paths == 1..5          \* 1: where the file is at first
To == [d \in Dev |-> IF d = "a" THEN {2, 4} ELSE {3, 5}]
One == 11              \* the id the file has, and the id it gets when brought in again
Two == 12
Keys == {One, Two} \cup Paths
\* a project: the path each id names (0 none), and for each path whether the file is there (1) or not (0)
Start == [k \in Keys |-> IF k = One \/ k = 1 THEN 1 ELSE 0]
Same == 9              \* in a change: nothing said of this
Nothing == [k \in Keys |-> Same]
Over(p, c) == [k \in Keys |-> IF c[k] = Same THEN p[k] ELSE c[k]]
Diff(p, q) == [k \in Keys |-> IF p[k] = q[k] THEN Same ELSE q[k]]

VARIABLES room, shadow, disk, flight, up, down, moves, again
vars == <<room, shadow, disk, flight, up, down, moves, again>>

Init == /\ room = Start /\ shadow = [d \in Dev |-> Start] /\ disk = [d \in Dev |-> Start]
        /\ flight = [d \in Dev |-> Nothing] /\ up = [d \in Dev |-> FALSE] /\ down = [d \in Dev |-> <<>>]
        /\ moves = [d \in Dev |-> {}] /\ again = FALSE

Move(d) == \E q \in To[d] \ moves[d] :
  /\ disk[d][disk[d][One]] = 1 /\ disk[d][q] = 0
  /\ disk' = [disk EXCEPT ![d] = [@ EXCEPT ![One] = q, ![q] = 1, ![disk[d][One]] = 0]]
  /\ moves' = [moves EXCEPT ![d] = @ \cup {q}]
  /\ UNCHANGED <<room, shadow, flight, up, down, again>>

\* the same bytes brought in again where the file was at first, by b, once it is not there
Bring == /\ ~again /\ disk["b"][One] # 1 /\ disk["b"][1] = 0
         /\ disk' = [disk EXCEPT !["b"] = [@ EXCEPT ![Two] = 1, ![1] = 1]]
         /\ again' = TRUE
         /\ UNCHANGED <<room, shadow, flight, up, down, moves>>

Send(d) == /\ flight[d] = Nothing /\ disk[d] # shadow[d]
           /\ flight' = [flight EXCEPT ![d] = Diff(shadow[d], disk[d])]
           /\ up' = [up EXCEPT ![d] = TRUE]
           /\ UNCHANGED <<room, shadow, disk, down, moves, again>>

\* the change as the room takes it
Placed(c) ==
  LET from == room[One] to == c[One]
      twoAt == IF c[Two] # Same THEN c[Two] ELSE room[Two]
      earlier == Drop /\ to # Same /\ to # from /\ c[from] = Same /\ room[from] = 1 /\ c[to] = 1 /\ twoAt # from
      c1 == IF earlier THEN [c EXCEPT ![from] = 0] ELSE c
  IN [k \in Keys |-> IF Spare /\ k \in Paths /\ to # Same /\ c1[k] = 0 /\ room[Two] = k THEN Same ELSE c1[k]]

Take(d) == /\ up[d]
           /\ LET r == Over(room, Placed(flight[d])) IN
              /\ room' = r
              /\ down' = [e \in Dev |-> Append(down[e], [by |-> d, proj |-> r])]
           /\ up' = [up EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<shadow, disk, flight, moves, again>>

Hear(d) ==
  /\ down[d] # <<>>
  /\ LET m == Head(down[d])
         mine == Diff(Over(shadow[d], flight[d]), disk[d])   \* changed here since its change on its way
         on == IF m.by = d THEN m.proj ELSE Over(m.proj, flight[d])
         all == IF m.by = d THEN mine ELSE Over(flight[d], mine)
         now == Over(on, mine)
         p == disk[d][Two]
         kept == IF Again /\ d = "b" /\ p # 0 /\ (all[Two] # Same \/ (m.by = d /\ flight[d][Two] # Same)) /\ disk[d][p] = 1
                 THEN [now EXCEPT ![p] = 1] ELSE now
     IN /\ disk' = [disk EXCEPT ![d] = kept]
        /\ shadow' = [shadow EXCEPT ![d] = m.proj]
        /\ flight' = IF m.by = d THEN [flight EXCEPT ![d] = Nothing] ELSE flight
  /\ down' = [down EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED <<room, up, moves, again>>

Next == Bring \/ \E d \in Dev : Move(d) \/ Send(d) \/ Take(d) \/ Hear(d)
Spec == Init /\ [][Next]_vars

Quiet == \A d \in Dev : flight[d] = Nothing /\ down[d] = <<>> /\ disk[d] = shadow[d]
Projects == {room, disk["a"], disk["b"]}
Named == Quiet => \A p \in Projects : p[p[One]] = 1 /\ (p[Two] # 0 => p[p[Two]] = 1)
Once == Quiet => \A p \in Projects : \A q \in Paths : p[q] = 1 => q \in {p[One], p[Two]}
Agree == Quiet => disk["a"] = room /\ disk["b"] = room
=============================================================================
