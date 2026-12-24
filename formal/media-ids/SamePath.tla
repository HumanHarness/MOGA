------------------------------ MODULE SamePath ------------------------------
(***************************************************************************)
(* Two devices that each put a new file at one path before either hears of *)
(* the other's (core/sync-beside.ts, docs/decisions/sync.md media case 13, *)
(* #1812). A file goes to the room in two changes, as ops/live-keep.ts     *)
(* batch sends it: its entry in library/media.json (id, path) first, then  *)
(* its bytes. One change of a copy's is on its way at a time; the room     *)
(* answers and tells the other copy in one order; a link may drop, after   *)
(* which the copy is given the room's whole project.                       *)
(*                                                                         *)
(* A person may add their file while the other's entry is here and its     *)
(* bytes are not: refused then, as when a file is there (isThere).         *)
(*                                                                         *)
(* Kept: once all is quiet, each device's id names a path that holds its   *)
(* own bytes, in the room and on both devices, filed where it was filed.   *)
(* Lost: at no time are a file's bytes on no device and not in the room.   *)
(*                                                                         *)
(* Switches: Room (the room puts a new file beside another's), Copy (a     *)
(* copy does so for its own on top of what it hears), Entry (the entry     *)
(* says it is new, not only the bytes).                                    *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Room, Copy, Entry, Drops

Dev == {"a", "b"}
Other(d) == IF d = "a" THEN "b" ELSE "a"
None == "none"
Paths == {1, 2, 3}   \* logo, logo-2, logo-3

\* a project: each device's entry (the path its id names, 0 none), what each path holds (whose bytes), and the library
\* folder, by path, a file is filed in as it comes in (whose filing it is: ops/organize.ts keys it by the path)
Empty == [entry |-> [d \in Dev |-> 0], bytes |-> [p \in Paths |-> None], filed |-> [p \in Paths |-> None]]

VARIABLES
  room,    \* the room's project
  shadow,  \* each copy's: the room's project as it last heard it
  disk,    \* each copy's files: its project with its own changes on top; "coming": bytes not fetched yet
  flight,  \* the change on its way: [kind, path], or kind "none"
  up,      \* whether that change is still to be taken by the room
  down,    \* what the room has told each copy and it has not applied: states of the room with whose change each is
  did, drops

vars == <<room, shadow, disk, flight, up, down, did, drops>>
NoFlight == [kind |-> "none", path |-> 0]

Init == /\ room = Empty /\ shadow = [d \in Dev |-> Empty] /\ disk = [d \in Dev |-> Empty]
        /\ flight = [d \in Dev |-> NoFlight] /\ up = [d \in Dev |-> FALSE] /\ down = [d \in Dev |-> <<>>]
        /\ did = {} /\ drops = 0

\* whether another file is at p in this project than d's: another's entry, or another's bytes
Taken(proj, d, p) == proj.entry[Other(d)] = p \/ proj.bytes[p] \notin {None, d}
Free(proj, d) == CHOOSE p \in Paths : ~Taken(proj, d, p) /\ \A q \in Paths : q < p => Taken(proj, d, q)
Beside(proj, d, p) == IF Taken(proj, d, p) THEN Free(proj, d) ELSE p

Add(d) ==
  /\ d \notin did
  /\ IF disk[d].bytes[1] = None /\ disk[d].entry[Other(d)] # 1
     THEN disk' = [disk EXCEPT ![d].entry[d] = 1, ![d].bytes[1] = d]
     ELSE disk' = [disk EXCEPT ![d].entry[d] = 2, ![d].bytes[2] = d]   \* refused: they pick another name
  /\ did' = did \cup {d}
  /\ UNCHANGED <<room, shadow, flight, up, down, drops>>

Mine(d) == disk[d].entry[d]
\* the entry first, then the bytes
Send(d) ==
  /\ d \in did /\ flight[d].kind = "none"
  /\ \/ /\ shadow[d].entry[d] # Mine(d)
        /\ flight' = [flight EXCEPT ![d] = [kind |-> "entry", path |-> Mine(d)]]
     \/ /\ shadow[d].entry[d] = Mine(d) /\ shadow[d].bytes[Mine(d)] # d
        /\ flight' = [flight EXCEPT ![d] = [kind |-> "bytes", path |-> Mine(d)]]
  /\ up' = [up EXCEPT ![d] = TRUE]
  /\ UNCHANGED <<room, shadow, disk, down, did, drops>>

Take(d) ==
  /\ up[d]
  /\ LET f == flight[d]
         new == IF f.kind = "entry" THEN Entry /\ shadow[d].entry[d] = 0 ELSE TRUE
         p == IF Room /\ new THEN Beside(room, d, f.path) ELSE f.path
         r == IF f.kind = "entry" THEN [room EXCEPT !.entry[d] = p, !.filed[p] = IF room.entry[d] = 0 THEN d ELSE @] ELSE [room EXCEPT !.bytes[p] = d]
     IN /\ room' = r
        /\ down' = [e \in Dev |-> Append(down[e], [by |-> d, proj |-> r])]
  /\ up' = [up EXCEPT ![d] = FALSE]
  /\ UNCHANGED <<shadow, disk, flight, did, drops>>

\* what copy d has once the room's project is r. Its entry is where the room has it once it is there. Its bytes, while
\* the room has not taken them, are a change of this copy's: another's bytes at their path move them beside (Copy) or
\* go over them. Once taken they are the room's to say. landed: r has the change on its way.
On(d, r, landed) ==
  LET own == d \in did
      sent == shadow[d].bytes[Mine(d)] = d \/ (landed /\ flight[d].kind = "bytes")
      in == {p \in Paths : r.bytes[p] = d}
      named == IF r.entry[d] # 0 THEN r.entry[d] ELSE IF Copy THEN Beside(r, d, Mine(d)) ELSE Mine(d)
      at == IF ~own THEN 0
            ELSE IF sent THEN (IF in # {} THEN CHOOSE p \in in : TRUE ELSE named)
            ELSE IF Copy /\ r.bytes[named] = Other(d) THEN Free(r, d) ELSE named
      holds == own /\ ~sent /\ r.bytes[at] \in {None, d}
  IN [entry |-> [e \in Dev |-> IF e = d THEN at ELSE r.entry[e]],
      bytes |-> [p \in Paths |-> IF holds /\ p = at THEN d ELSE r.bytes[p]],
      filed |-> r.filed]

Hear(d) ==
  /\ down[d] # <<>>
  /\ LET m == Head(down[d]) landed == m.by = d IN
     /\ disk' = [disk EXCEPT ![d] = On(d, m.proj, landed)]
     /\ shadow' = [shadow EXCEPT ![d] = m.proj]
     /\ flight' = IF landed THEN [flight EXCEPT ![d] = NoFlight] ELSE flight
  /\ down' = [down EXCEPT ![d] = Tail(@)]
  /\ UNCHANGED <<room, up, did, drops>>

\* the link drops with a change on its way, taken by the room or not; the copy hears the whole project next, which says
Drop(d) ==
  /\ drops < Drops /\ (flight[d].kind # "none" \/ down[d] # <<>>)
  /\ LET landed == flight[d].kind # "none" /\ ~up[d] IN
     /\ disk' = [disk EXCEPT ![d] = On(d, room, landed)]
     /\ shadow' = [shadow EXCEPT ![d] = room]
  /\ flight' = [flight EXCEPT ![d] = NoFlight]
  /\ up' = [up EXCEPT ![d] = FALSE]
  /\ down' = [down EXCEPT ![d] = <<>>]
  /\ drops' = drops + 1
  /\ UNCHANGED <<room, did>>

Next == \E d \in Dev : Add(d) \/ Send(d) \/ Take(d) \/ Hear(d) \/ Drop(d)
Spec == Init /\ [][Next]_vars

Quiet == /\ did = Dev /\ \A d \in Dev : flight[d].kind = "none" /\ down[d] = <<>>
         /\ \A d \in Dev : shadow[d].entry[d] = Mine(d) /\ shadow[d].bytes[Mine(d)] = d
Names(proj, d) == proj.entry[d] # 0 /\ proj.bytes[proj.entry[d]] = d
\* nothing left to do, and every project has each file under its id
Kept == ~(ENABLED Next) => Quiet /\ \A d \in Dev : room.filed[room.entry[d]] = d /\ Names(room, d) /\ Names(disk["a"], d) /\ Names(disk["b"], d)
Lost == \A d \in did : \E p \in Paths : room.bytes[p] = d \/ disk[d].bytes[p] = d
=============================================================================
