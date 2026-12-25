------------------------------- MODULE Names -------------------------------
(***************************************************************************)
(* Files moved on two devices while elements name them by path, and        *)
(* another file brought in where the first one was (core/sync-names.ts,    *)
(* #2680). A media id has a path; an element names a path, and means the   *)
(* file that was there on its device when it was named. One change of a    *)
(* copy's is on its way at a time; the room tells both copies in one       *)
(* order. Moving a file on a device renames what names it there.           *)
(*                                                                         *)
(* Shows: once all is quiet, each element names the path of the file it    *)
(* was given, in the room and on both devices.                             *)
(*                                                                         *)
(* Switches: Mark (a change says which id's file each name in it is, and   *)
(* goes in as that file's path), Follow (the room renames, before a change *)
(* that moves a file, what names it in the project), Here (a copy does the *)
(* same for its own moves on top of what it hears), Meant (what changed is *)
(* measured by the file a name means, not by its text).                    *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Mark, Follow, Here, Meant

Dev == {"a", "b"}
One == 1               \* the file there at first, at path 1
Two == 2               \* the one a brings in later, at path 1 too
Ids == {One, Two}
To == [d \in Dev |-> IF d = "a" THEN {2, 4} ELSE {3}]
Same == 9              \* in a change: nothing said of this
Nothing == [at |-> [i \in Ids |-> Same], el |-> [k \in Dev |-> Same], id |-> [k \in Dev |-> 0]]
\* at: each id's path (0: not in the project); el: the path each element names (0: no element yet), one per device
Start == [at |-> [i \in Ids |-> IF i = One THEN 1 ELSE 0], el |-> [k \in Dev |-> 0]]

After(p, c) == [i \in Ids |-> IF c.at[i] = Same THEN p.at[i] ELSE c.at[i]]
\* where a name goes when the files of `from` go to `to`
Went(n, from, to) ==
  IF \E i \in Ids : n # 0 /\ from[i] = n /\ to[i] # n /\ \A j \in Ids : ~(from[j] = n /\ to[j] = n)
  THEN to[CHOOSE i \in Ids : from[i] = n] ELSE n
Over(p, c, follow) ==
  LET at == After(p, c) IN
  [at |-> at,
   el |-> [k \in Dev |-> IF c.el[k] = Same THEN IF follow THEN Went(p.el[k], p.at, at) ELSE p.el[k]
                         ELSE IF Mark /\ c.id[k] # 0 THEN at[c.id[k]] ELSE c.el[k]]]
\* a name is compared with where the moves take the one before it: the same text can be another file's name by now
Diff(p, q) ==
  LET was == [k \in Dev |-> IF Meant THEN Went(p.el[k], p.at, q.at) ELSE p.el[k]] IN
  [at |-> [i \in Ids |-> IF p.at[i] = q.at[i] THEN Same ELSE q.at[i]],
   el |-> [k \in Dev |-> IF was[k] = q.el[k] THEN Same ELSE q.el[k]],
   id |-> [k \in Dev |-> IF was[k] # q.el[k] /\ q.el[k] # 0 /\ \E i \in Ids : q.at[i] = q.el[k]
                         THEN CHOOSE i \in Ids : q.at[i] = q.el[k] ELSE 0]]

VARIABLES room, shadow, disk, flight, up, down, moves, given
vars == <<room, shadow, disk, flight, up, down, moves, given>>

Init == /\ room = Start /\ shadow = [d \in Dev |-> Start] /\ disk = [d \in Dev |-> Start]
        /\ flight = [d \in Dev |-> Nothing] /\ up = [d \in Dev |-> FALSE] /\ down = [d \in Dev |-> <<>>]
        /\ moves = [d \in Dev |-> {}] /\ given = [k \in Dev |-> 0]

\* every name of the file on this device follows it (ops/media-follow.ts)
Move(d) == \E i \in Ids, q \in To[d] \ moves[d] :
  /\ disk[d].at[i] # 0
  /\ LET at == [disk[d].at EXCEPT ![i] = q] IN
     disk' = [disk EXCEPT ![d] = [at |-> at, el |-> [k \in Dev |-> Went(@.el[k], @.at, at)]]]
  /\ moves' = [moves EXCEPT ![d] = @ \cup {q}]
  /\ UNCHANGED <<room, shadow, flight, up, down, given>>

Bring == /\ disk["a"].at[Two] = 0 /\ disk["a"].at[One] # 1
         /\ disk' = [disk EXCEPT !["a"].at[Two] = 1]
         /\ UNCHANGED <<room, shadow, flight, up, down, moves, given>>

\* a device's element shows a file, as its path is there; given another once at most
Name(d) == \E i \in Ids \ {given[d]} :
  /\ disk[d].at[i] # 0 /\ (given[d] = 0 \/ i = Two)
  /\ disk' = [disk EXCEPT ![d].el[d] = disk[d].at[i]]
  /\ given' = [given EXCEPT ![d] = i]
  /\ UNCHANGED <<room, shadow, flight, up, down, moves>>

Send(d) == /\ flight[d] = Nothing /\ disk[d] # shadow[d]
           /\ flight' = [flight EXCEPT ![d] = Diff(shadow[d], disk[d])]
           /\ up' = [up EXCEPT ![d] = TRUE]
           /\ UNCHANGED <<room, shadow, disk, down, moves, given>>

Take(d) == /\ up[d]
           /\ LET r == Over(room, flight[d], Follow) IN
              /\ room' = r
              /\ down' = [e \in Dev |-> Append(down[e], [by |-> d, proj |-> r])]
           /\ up' = [up EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<shadow, disk, flight, moves, given>>

Hear(d) ==
  /\ down[d] # <<>>
  /\ LET m == Head(down[d])
         mine == Diff(Over(shadow[d], flight[d], Here), disk[d])   \* changed here since its change on its way
         on == IF m.by = d THEN m.proj ELSE Over(m.proj, flight[d], Here)
     IN /\ disk' = [disk EXCEPT ![d] = Over(on, mine, Here)]
        /\ shadow' = [shadow EXCEPT ![d] = m.proj]
        /\ flight' = IF m.by = d THEN [flight EXCEPT ![d] = Nothing] ELSE flight
  /\ down' = [down EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED <<room, up, moves, given>>

Next == Bring \/ \E d \in Dev : Move(d) \/ Name(d) \/ Send(d) \/ Take(d) \/ Hear(d)
Spec == Init /\ [][Next]_vars

Quiet == \A d \in Dev : flight[d] = Nothing /\ down[d] = <<>> /\ disk[d] = shadow[d]
Projects == {room, disk["a"], disk["b"]}
Shows == Quiet => \A p \in Projects : \A k \in Dev : given[k] # 0 => p.el[k] = p.at[given[k]]
Agree == Quiet => disk["a"] = room /\ disk["b"] = room
=============================================================================
