------------------------------ MODULE Replaced ------------------------------
(***************************************************************************)
(* A device moves a file and puts another one where it was, while a second *)
(* device, which has not heard, replaces the file or moves it elsewhere    *)
(* (core/sync-beside.ts settled and follows, #1802). What the second says  *)
(* of the old path is about the file that was there: the bytes that        *)
(* replace it carry its id and go where it is now, and the removal that is *)
(* part of its move carries the bytes it removes and leaves any others.    *)
(* One change of a copy's is on its way at a time; the room tells both     *)
(* copies in one order; a copy measures what it has not sent again on top  *)
(* of what it hears.                                                       *)
(*                                                                         *)
(* Both: once all is quiet, the file's id has the last bytes given to it   *)
(* and the other file's id has the other's, on both devices and in the     *)
(* room.                                                                   *)
(*                                                                         *)
(* Switches: Of (a removal says which bytes), Id (a replacement says which *)
(* id), With (a move takes what replaced the file with it); Here (a copy    *)
(* uses the first two for what it has not sent, as the room does).         *)
(***************************************************************************)
EXTENDS Naturals, Sequences

CONSTANTS Of, Id, With, Here

Dev == {"a", "b"}
Paths == 1..3                      \* 1: where the file is at first; 2, 3: where a and b move it
One == 11  Two == 12               \* the file's id, and the other file's
Keys == {One, Two} \cup Paths
First == 1  New == 2  Other == 3   \* bytes: the file's, what replaces it, the other file's; 0 none
Same == 9                          \* in a change: nothing said of this
Nothing == [k \in Keys |-> Same]
Start == [k \in Keys |-> IF k = One \/ k = 1 THEN 1 ELSE 0]
Over(p, c) == [k \in Keys |-> IF c[k] = Same THEN p[k] ELSE c[k]]
Diff(p, q) == [k \in Keys |-> IF p[k] = q[k] THEN Same ELSE q[k]]

\* a change made on `was`, as it goes on top of `now`
Placed(now, was, c, of, id) ==
  LET drop(k) == of /\ k \in Paths /\ c[k] = 0 /\ now[k] # 0 /\ now[k] # was[k]
      \* bytes put over a file whose id is not moved by the same change follow the id
      goes(k) == id /\ k \in Paths /\ c[k] \notin {0, Same} /\ was[k] # 0 /\ was[One] = k /\ c[One] = Same /\ now[One] # k
      to == {k \in Paths : goes(k)}
      \* a file moved that was replaced where it was: what replaced it is moved
      old == was[One] new == c[One]
      with == With /\ new # Same /\ now[One] = old /\ now[Two] # old /\ now[old] \notin {0, was[old]}
  IN [k \in Keys |-> IF with /\ k = new THEN now[old]
                     ELSE IF with /\ k = old THEN c[old]
                     ELSE IF drop(k) \/ k \in to THEN Same
                     ELSE IF k \in Paths /\ to # {} /\ now[One] = k THEN c[CHOOSE j \in to : TRUE]
                     ELSE c[k]]
\* the later of two moves takes the earlier one's file with it (TwoMoves.tla)
Left(now, c) ==
  LET from == now[One] to == c[One] IN
  IF to # Same /\ to # from /\ c[from] = Same /\ now[from] = c[to] /\ (IF c[Two] # Same THEN c[Two] ELSE now[Two]) # from
  THEN [c EXCEPT ![from] = 0] ELSE c

VARIABLES room, shadow, disk, flight, up, down, did
vars == <<room, shadow, disk, flight, up, down, did>>

Init == /\ room = Start /\ shadow = [d \in Dev |-> Start] /\ disk = [d \in Dev |-> Start]
        /\ flight = [d \in Dev |-> Nothing] /\ up = [d \in Dev |-> FALSE] /\ down = [d \in Dev |-> <<>>] /\ did = {}

Do(d, what, project) == /\ what \notin did /\ did' = did \cup {what}
                        /\ disk' = [disk EXCEPT ![d] = project]
                        /\ UNCHANGED <<room, shadow, flight, up, down>>
Moved(p, to) == [p EXCEPT ![One] = to, ![to] = p[p[One]], ![p[One]] = 0]
Act == \/ disk["a"][One] = 1 /\ Do("a", "move", Moved(disk["a"], 2))
       \/ "move" \in did /\ disk["a"][1] = 0 /\ Do("a", "other", [disk["a"] EXCEPT ![Two] = 1, ![1] = Other])
       \* b does one of the two, before it hears of the move
       \/ disk["b"][One] = 1 /\ "replace" \notin did /\ Do("b", "elsewhere", Moved(disk["b"], 3))
       \/ disk["b"][One] = 1 /\ "elsewhere" \notin did /\ Do("b", "replace", [disk["b"] EXCEPT ![1] = New])

Send(d) == /\ flight[d] = Nothing /\ disk[d] # shadow[d]
           /\ flight' = [flight EXCEPT ![d] = Diff(shadow[d], disk[d])]
           /\ up' = [up EXCEPT ![d] = TRUE]
           /\ UNCHANGED <<room, shadow, disk, down, did>>

\* what the change was made on is what its hints say, however much its copy has heard since
VARIABLE made
Take(d) == /\ up[d]
           /\ LET c == Left(room, Placed(room, made[d], flight[d], Of, Id)) r == Over(room, c) IN
              /\ room' = r
              /\ down' = [e \in Dev |-> Append(down[e], [by |-> d, proj |-> r])]
           /\ up' = [up EXCEPT ![d] = FALSE]
           /\ UNCHANGED <<shadow, disk, flight, did>>

Hear(d) ==
  /\ down[d] # <<>>
  /\ LET m == Head(down[d])
         was == Over(shadow[d], flight[d])
         on == IF m.by = d THEN m.proj ELSE Over(m.proj, Left(m.proj, Placed(m.proj, made[d], flight[d], Of /\ Here, Id /\ Here)))
         \* its change on its way as this copy has it on disk is not a change of its own again
         mine == IF disk[d] = was THEN Nothing ELSE Diff(was, disk[d])
     IN /\ disk' = [disk EXCEPT ![d] = Over(on, Left(on, Placed(on, was, mine, Of /\ Here, Id /\ Here)))]
        /\ shadow' = [shadow EXCEPT ![d] = m.proj]
        /\ flight' = IF m.by = d THEN [flight EXCEPT ![d] = Nothing] ELSE flight
  /\ down' = [down EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED <<room, up, did>>

Next == \/ (Act /\ UNCHANGED made)
        \/ \E d \in Dev : \/ Send(d) /\ made' = [made EXCEPT ![d] = shadow[d]]
                          \/ (Take(d) \/ Hear(d)) /\ UNCHANGED made
Spec == Init /\ made = [d \in Dev |-> Start] /\ [][Next]_<<vars, made>>

Quiet == \A d \in Dev : flight[d] = Nothing /\ down[d] = <<>> /\ disk[d] = shadow[d]
Projects == {room, disk["a"], disk["b"]}
Both == Quiet => \A p \in Projects : /\ p[p[One]] = IF "replace" \in did THEN New ELSE First
                                     /\ "other" \in did => p[p[Two]] = Other
Agree == Quiet => disk["a"] = room /\ disk["b"] = room
=============================================================================
