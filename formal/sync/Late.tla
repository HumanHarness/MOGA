---------------------------- MODULE Late ----------------------------
\* One copy hears the room while another program writes the same file (docs/decisions/sync.md#late, ops/live-late.ts,
\* #2962). The program (an editor, an agent's own file tool, git) takes no lock of the project's, so it may write between
\* any two steps of the copy, which Room.tla takes as one (Hear). The file has two properties: the program changes `mine`,
\* the other copies `theirs`. The copy looks at the file's stamp, reads it when it is changed here, plans, writes the
\* file, and records that in the history.
\*
\*   Kept     what the program wrote last is on this copy's disk, whatever the room sends meanwhile.
\*   Noticed  a copy at rest whose file differs from what the room agreed knows it, or its next look finds it.
\*   Lands    (liveness) once the program and the others stop, the room and the disk have what both wrote last.
\*
\* Asks = TRUE is the code: right before it writes the file the copy looks at its stamp again, and what was written since
\* the plan goes over the room's value (Late.keep). FALSE is the code before: the plan was written over it.
\* Early = TRUE is the code: the stamp of the copy's own write is taken at once (writeLocal `put`). FALSE is the code
\* before: taken after the history's commit, so a write made during the commit was taken for the copy's own.
\* Assumed: asking, reading and writing one file is one step (microseconds, no commit and no other file between them).
EXTENDS Naturals
CONSTANTS Writes, Theirs, Asks, Early
VARIABLES
  room,    \* the room's file
  shadow,  \* the room's file as this copy last heard it (LiveSync.shadow)
  disk,
  moved,   \* the file's stamp is not the one the copy has (Stamps.wrote)
  dirty,   \* the copy knows the file is changed here (LiveSync.dirty)
  pc,      \* at rest, looked, planned, wrote
  plan,    \* what the copy is to write
  made     \* ghost: what the program wrote last
vars == <<room, shadow, disk, moved, dirty, pc, plan, made>>

None == [mine |-> 0, theirs |-> 0]
Init == /\ room = None /\ shadow = None /\ disk = None /\ plan = None
        /\ moved = FALSE /\ dirty = FALSE /\ pc = "rest" /\ made = 0

\* The program edits the file as it is now, at any moment.
Write == /\ made < Writes /\ made' = made + 1
         /\ disk' = [disk EXCEPT !.mine = made + 1] /\ moved' = TRUE
         /\ UNCHANGED <<room, shadow, dirty, pc, plan>>
\* Another copy's change reaches the room.
Peer == /\ room.theirs < Theirs /\ room' = [room EXCEPT !.theirs = @ + 1]
        /\ UNCHANGED <<shadow, disk, moved, dirty, pc, plan, made>>

\* applyRemote: the stamps looked at, ...
Look == /\ pc = "rest" /\ room # shadow /\ pc' = "looked"
        /\ dirty' = (dirty \/ moved) /\ moved' = FALSE
        /\ UNCHANGED <<room, shadow, disk, plan, made>>
\* ... the files changed here read, and the room's change planned under them, ...
Read == /\ pc = "looked" /\ pc' = "planned" /\ shadow' = room
        /\ plan' = [mine |-> IF dirty THEN disk.mine ELSE room.mine, theirs |-> room.theirs]
        /\ UNCHANGED <<room, disk, moved, dirty, made>>
\* ... the file written (writeLocal), ...
Place == /\ pc = "planned" /\ pc' = "wrote"
         /\ LET late == Asks /\ moved
                next == IF late THEN [plan EXCEPT !.mine = disk.mine] ELSE plan
            IN /\ disk' = next
               /\ dirty' = (next # shadow)
         /\ moved' = IF Early THEN FALSE ELSE TRUE
         /\ UNCHANGED <<room, shadow, plan, made>>
\* ... and the history's commit made.
Record == /\ pc = "wrote" /\ pc' = "rest"
          /\ moved' = IF Early THEN moved ELSE FALSE
          /\ UNCHANGED <<room, shadow, disk, dirty, plan, made>>
\* flush, on its own every few seconds too: what differs goes to the room. It is heard at once here.
Send == /\ pc = "rest" /\ room = shadow /\ (dirty \/ moved)
        /\ room' = disk /\ shadow' = disk /\ dirty' = FALSE /\ moved' = FALSE
        /\ UNCHANGED <<disk, pc, plan, made>>

Step == Look \/ Read \/ Place \/ Record \/ Send
Next == Write \/ Peer \/ Step
Spec == Init /\ [][Next]_vars /\ WF_vars(Step)

Kept == disk.mine = made
Noticed == pc = "rest" /\ disk # shadow => dirty \/ moved
Lands == <>[](room = disk /\ room.mine = made)
\* Reachability: a write lands between the plan and the write of the file.
NoLate == ~(pc = "planned" /\ moved)
=============================================================================
