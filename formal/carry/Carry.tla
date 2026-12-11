------------------------------ MODULE Carry ------------------------------
(***************************************************************************)
(* Carrying what D1 kept before rooms and spaces kept it (hub/legacy.ts,   *)
(* docs/decisions/hub.md#carry-over). One old project with a public link, *)
(* and one person's favorite.                                              *)
(*                                                                         *)
(* A room takes its project in its turn: its line in its space's list, its *)
(* link, its chunks held in the space, the record last, then D1's rows go *)
(* (room-meta.ts MetaCore.carry). Two carriers may ask at once (the cron  *)
(* and a copy joining); either may be cut off anywhere and ask again. Once *)
(* the room has a record its owner may stop the link or delete the        *)
(* project. A person's space takes their favorite once, in its turn, then  *)
(* they may let it go (space.ts SpaceHost.carry).                          *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A room that has a record has everything its project kept           *)
(*     (Whole): its line in the list and its link, unless its owner since *)
(*     deleted the project or stopped the link.                            *)
(*  2. Nothing its owner ended comes back (NoComeback): a stopped link,   *)
(*     a deleted project's line, a favorite let go.                       *)
(*  3. D1's rows go only once the room or space took them (NoLoss).       *)
(*                                                                         *)
(* Each switch turns one part off:                                         *)
(*   RecordLast  the record is written last (not: first)                   *)
(*   InTurn      a carry runs in the room's turn, checking for a record   *)
(*               there (not: checked, then written outside the turn)       *)
(*   Once        a space takes a person's data once (not: at every ask)   *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS RecordLast, InTurn, Once

Carriers == {"cron", "join"}
\* the order the room takes it in: the record last, or first
Order == IF RecordLast THEN <<"list", "share", "record", "drop">> ELSE <<"record", "list", "share", "drop">>

VARIABLES
  d1,        \* D1 still keeps the project's rows
  listed,    \* the space lists the project
  link,      \* the room keeps its link
  record,    \* the room has the project's record
  deleted,   \* its owner deleted the project
  stopped,   \* its owner stopped the link
  pc,        \* each carrier: 0 idle, 1..4 the step of Order it does next, 5 done
  turn,      \* the carrier in the room's turn ("none" when free)
  crashes,
  fd1,       \* D1 keeps the person's favorite
  fav,       \* the space keeps it
  flag,      \* the space took the person's data
  letgo      \* the person let it go

vars == <<d1, listed, link, record, deleted, stopped, pc, turn, crashes, fd1, fav, flag, letgo>>

Init ==
  /\ d1 = TRUE /\ listed = FALSE /\ link = FALSE /\ record = FALSE
  /\ deleted = FALSE /\ stopped = FALSE
  /\ pc = [c \in Carriers |-> 0] /\ turn = "none" /\ crashes = 0
  /\ fd1 = TRUE /\ fav = FALSE /\ flag = FALSE /\ letgo = FALSE

P == <<fd1, fav, flag, letgo>>

\* a carrier starts: in the room's turn it finds the record there or not; outside, it reads first and writes later
Start(c) ==
  /\ pc[c] = 0 /\ (InTurn => turn = "none")
  /\ IF record
       THEN pc' = [pc EXCEPT ![c] = 5] /\ UNCHANGED turn
       ELSE /\ pc' = [pc EXCEPT ![c] = 1]
            /\ turn' = IF InTurn THEN c ELSE turn
  /\ UNCHANGED <<d1, listed, link, record, deleted, stopped, crashes>> /\ UNCHANGED P

Step(c) ==
  /\ pc[c] \in 1..4 /\ d1    \* D1's rows read at the start; gone, there is nothing to write
  /\ LET s == Order[pc[c]] IN
       /\ listed' = IF s = "list" THEN TRUE ELSE listed
       /\ link' = IF s = "share" THEN TRUE ELSE link
       /\ record' = IF s = "record" THEN TRUE ELSE record
       /\ d1' = IF s = "drop" THEN FALSE ELSE d1
  /\ pc' = [pc EXCEPT ![c] = @ + 1]
  /\ turn' = IF pc[c] = 4 /\ turn = c THEN "none" ELSE turn
  /\ UNCHANGED <<deleted, stopped, crashes>> /\ UNCHANGED P

\* D1's rows went (another carrier dropped them): nothing left to take
Done(c) ==
  /\ pc[c] \in 1..4 /\ ~d1
  /\ pc' = [pc EXCEPT ![c] = 5] /\ turn' = IF turn = c THEN "none" ELSE turn
  /\ UNCHANGED <<d1, listed, link, record, deleted, stopped, crashes>> /\ UNCHANGED P

\* cut off anywhere: it asks again later
Crash(c) ==
  /\ pc[c] \in 1..4 /\ crashes < 2
  /\ pc' = [pc EXCEPT ![c] = 0] /\ crashes' = crashes + 1
  /\ turn' = IF turn = c THEN "none" ELSE turn
  /\ UNCHANGED <<d1, listed, link, record, deleted, stopped>> /\ UNCHANGED P

\* the owner acts on a project whose room has its record, in the room's turn
Stop ==
  /\ record /\ ~stopped /\ (InTurn => turn = "none")
  /\ stopped' = TRUE /\ link' = FALSE
  /\ UNCHANGED <<d1, listed, record, deleted, pc, turn, crashes>> /\ UNCHANGED P

Delete ==
  /\ record /\ ~deleted /\ (InTurn => turn = "none")
  /\ deleted' = TRUE /\ listed' = FALSE
  /\ UNCHANGED <<d1, link, record, stopped, pc, turn, crashes>> /\ UNCHANGED P

\* ---- the person's space: any ask of their own data takes what D1 kept first (once, with Once) ----
Take ==
  /\ fd1 /\ (Once => ~flag)
  /\ fav' = TRUE /\ flag' = TRUE
  /\ UNCHANGED <<fd1, letgo>> /\ UNCHANGED <<d1, listed, link, record, deleted, stopped, pc, turn, crashes>>

DropFav ==
  /\ fd1 /\ flag /\ fd1' = FALSE
  /\ UNCHANGED <<fav, flag, letgo>> /\ UNCHANGED <<d1, listed, link, record, deleted, stopped, pc, turn, crashes>>

LetGo ==
  /\ flag /\ fav /\ ~letgo
  /\ fav' = FALSE /\ letgo' = TRUE
  /\ UNCHANGED <<fd1, flag>> /\ UNCHANGED <<d1, listed, link, record, deleted, stopped, pc, turn, crashes>>

Next ==
  \/ \E c \in Carriers : Start(c) \/ Step(c) \/ Done(c) \/ Crash(c)
  \/ Stop \/ Delete \/ Take \/ DropFav \/ LetGo

Spec == Init /\ [][Next]_vars

\* 1. a room with a record has its project whole, but for what its owner ended
Whole == record => ((listed \/ deleted) /\ (link \/ stopped))

\* 2. what its owner ended stays ended
NoComeback == (stopped => ~link) /\ (deleted => ~listed) /\ (letgo => ~fav)

\* 3. D1's rows go only once taken
NoLoss == (~d1 => record) /\ (~fd1 => (fav \/ letgo))
=============================================================================
