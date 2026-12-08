------------------------------ MODULE Ledger ------------------------------
(***************************************************************************)
(* One chunk in the chunk ledger (hub/ledger.ts, docs/decisions/hub.md#chunk-ledger):  *)
(* its row says its size and how many spaces hold it, in the shard its    *)
(* hash names, and a shard can split into 16 by one more hex digit.        *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Bytes a space or a listed package holds are never deleted (Safe).   *)
(*  2. The row the ledger answers with counts exactly the spaces that      *)
(*     hold the chunk, through a split and a split cut off half way       *)
(*     (Counted).                                                          *)
(*                                                                         *)
(* Who acts:                                                               *)
(*  - two spaces, each saving once: it reads that the Hub has the chunk,  *)
(*    counts it up in its turn, and later lets it go;                      *)
(*  - an uploader: claims the row, writes the bytes to R2, gives its size; *)
(*  - a publish: reads that the Hub has the chunk, lists it in D1's        *)
(*    package_chunks, then touches its row;                                *)
(*  - the sweep (one per shard at a time): dooms a row nobody holds and   *)
(*    nobody touched for an hour, spares it when a package lists it,       *)
(*    deletes its bytes, then drops the row;                               *)
(*  - the parent shard splitting: copies each row to its child, then lets *)
(*    its own go, in its turn; cut off between the two, it copies again.  *)
(*                                                                         *)
(* An hour passing (Tick) makes rows sweepable. It is assumed not to      *)
(* pass while an upload is between its claim and its size: an upload of   *)
(* one chunk (at most 32 MB) takes well under an hour.                     *)
(*                                                                         *)
(* Each switch turns one part of the design off:                          *)
(*   Need       a count-up is refused for a chunk without bytes or doomed *)
(*              (D1 before: counted up whatever the row)                   *)
(*   Claim      an upload claims its row before writing the bytes, and is *)
(*              refused while the row is doomed (before: bytes, then row)  *)
(*   Touch      a publish touches its chunks after listing them, refused  *)
(*              when doomed (before: listed only)                          *)
(*   AbsAdopt   a split copies a row whole (not: adds it to the child's)  *)
(*   ParentFirst a splitting parent answers for a row it still has, the   *)
(*              child only for one it gave away (not: the child first)    *)
(*   DropCopy   a splitting parent dropping a row drops the copy a move   *)
(*              cut off left in its child (not: its own row only)         *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Need, Claim, Touch, AbsAdopt, ParentFirst, DropCopy, Split

Spaces == {"s1", "s2"}

NoRow == [ex |-> FALSE, sp |-> 0, sz |-> FALSE, doom |-> FALSE, fresh |-> FALSE]
NewRow(sp, sz) == [ex |-> TRUE, sp |-> sp, sz |-> sz, doom |-> FALSE, fresh |-> TRUE]

VARIABLES
  prow,     \* the row in the parent shard
  crow,     \* the row in the child shard (after a split)
  st,       \* the parent's split marker: whole, splitting, split
  mv,       \* the parent's move of this row: idle, or adopted (the child has it, the parent not yet let go)
  crashes,  \* how many times a move was cut off
  r2,       \* the bytes are in R2
  holders,  \* the spaces whose count-up landed and that still hold it
  pc,       \* each space: idle, checked, held, done
  up,       \* the uploader: idle, claimed, written
  ups,      \* uploads finished
  pkg,      \* the publish: none, checked, listed, live, failed
  listed,   \* D1's package_chunks lists the chunk
  sw        \* the sweep: idle, doomed, checked, deleted

vars == <<prow, crow, st, mv, crashes, r2, holders, pc, up, ups, pkg, listed, sw>>

\* where the ledger answers for the chunk: the parent forwards to its child what it no longer answers for itself
Route ==
  IF st = "whole" THEN "p"
  ELSE IF st = "split" THEN "c"
  ELSE IF ParentFirst THEN (IF prow.ex THEN "p" ELSE "c")
  ELSE (IF crow.ex THEN "c" ELSE "p")

Row == IF Route = "p" THEN prow ELSE crow
SetRow(r) == IF Route = "p" THEN prow' = r /\ crow' = crow ELSE crow' = r /\ prow' = prow

\* the Hub has the bytes, as chunks/missing and a save's size check read it
Present == Row.ex /\ Row.sz /\ ~Row.doom

\* nothing else runs in the parent's turn while a move is between the copy and the letting go
Calm == mv = "idle"

Init ==
  /\ prow = NewRow(0, TRUE) /\ crow = NoRow
  /\ st = "whole" /\ mv = "idle" /\ crashes = 0
  /\ r2 = TRUE /\ holders = {}
  /\ pc = [s \in Spaces |-> "idle"]
  /\ up = "idle" /\ ups = 0
  /\ pkg = "none" /\ listed = FALSE
  /\ sw = "idle"

Off == <<st, mv, crashes>>

\* ---- a space saves, then lets go ----
Check(s) ==
  /\ pc[s] = "idle" /\ Present
  /\ pc' = [pc EXCEPT ![s] = "checked"]
  /\ UNCHANGED <<prow, crow, r2, holders, up, ups, pkg, listed, sw>> /\ UNCHANGED Off

CountUp(s) ==
  /\ Calm /\ pc[s] = "checked"
  /\ IF Need /\ ~Present
       THEN /\ pc' = [pc EXCEPT ![s] = "idle"]   \* refused: the save is told to send the chunk again
            /\ UNCHANGED <<prow, crow, holders>>
       ELSE /\ SetRow(IF Row.ex THEN [Row EXCEPT !.sp = @ + 1] ELSE NewRow(1, FALSE))
            /\ holders' = holders \cup {s}
            /\ pc' = [pc EXCEPT ![s] = "held"]
  /\ UNCHANGED <<r2, up, ups, pkg, listed, sw>> /\ UNCHANGED Off

CountDown(s) ==
  /\ Calm /\ pc[s] = "held"
  /\ SetRow([Row EXCEPT !.sp = @ - 1, !.fresh = IF Row.sp = 1 THEN TRUE ELSE @])
  /\ holders' = holders \ {s}
  /\ pc' = [pc EXCEPT ![s] = "done"]
  /\ UNCHANGED <<r2, up, ups, pkg, listed, sw>> /\ UNCHANGED Off

\* ---- an upload ----
Claims ==
  /\ Calm /\ up = "idle" /\ ups < 2
  /\ IF ~Claim THEN up' = "claimed" /\ UNCHANGED <<prow, crow>>
     ELSE IF Row.ex /\ Row.doom THEN UNCHANGED <<up, prow, crow>>   \* refused: try again later
     ELSE /\ SetRow(IF Row.ex THEN [Row EXCEPT !.fresh = TRUE] ELSE NewRow(0, FALSE))
          /\ up' = "claimed"
  /\ UNCHANGED <<r2, holders, pc, ups, pkg, listed, sw>> /\ UNCHANGED Off

Writes ==
  /\ up = "claimed" /\ r2' = TRUE /\ up' = "written"
  /\ UNCHANGED <<prow, crow, holders, pc, ups, pkg, listed, sw>> /\ UNCHANGED Off

Puts ==
  /\ Calm /\ up = "written"
  /\ IF Claim /\ Row.ex /\ Row.doom THEN UNCHANGED <<prow, crow>>
     ELSE SetRow(IF Row.ex THEN [Row EXCEPT !.sz = TRUE] ELSE NewRow(0, TRUE))
  /\ up' = "idle" /\ ups' = ups + 1
  /\ UNCHANGED <<r2, holders, pc, pkg, listed, sw>> /\ UNCHANGED Off

\* ---- a publish lists the chunk for its package ----
PkgCheck ==
  /\ pkg = "none" /\ Present /\ pkg' = "checked"
  /\ UNCHANGED <<prow, crow, r2, holders, pc, up, ups, listed, sw>> /\ UNCHANGED Off

PkgList ==
  /\ pkg = "checked" /\ listed' = TRUE /\ pkg' = "listed"
  /\ UNCHANGED <<prow, crow, r2, holders, pc, up, ups, sw>> /\ UNCHANGED Off

PkgTouch ==
  /\ Calm /\ pkg = "listed"
  /\ IF ~Touch THEN pkg' = "live" /\ UNCHANGED <<prow, crow>>
     ELSE IF Present THEN pkg' = "live" /\ SetRow([Row EXCEPT !.fresh = TRUE])
     ELSE pkg' = "failed" /\ UNCHANGED <<prow, crow>>
  /\ UNCHANGED <<r2, holders, pc, up, ups, listed, sw>> /\ UNCHANGED Off

\* ---- the sweep ----
Doom ==
  /\ Calm /\ sw = "idle" /\ Row.ex /\ Row.sp = 0 /\ ~Row.fresh /\ ~Row.doom
  /\ SetRow([Row EXCEPT !.doom = TRUE]) /\ sw' = "doomed"
  /\ UNCHANGED <<r2, holders, pc, up, ups, pkg, listed>> /\ UNCHANGED Off

\* D1's package_chunks read after the doom: a listed chunk is spared (touched, so not doomed again for an hour)
Spare ==
  /\ Calm /\ sw = "doomed"
  /\ IF listed
       THEN SetRow([Row EXCEPT !.doom = FALSE, !.fresh = TRUE]) /\ sw' = "idle"
       ELSE UNCHANGED <<prow, crow>> /\ sw' = "checked"
  /\ UNCHANGED <<r2, holders, pc, up, ups, pkg, listed>> /\ UNCHANGED Off

Delete ==
  /\ sw = "checked" /\ r2' = FALSE /\ sw' = "deleted"
  /\ UNCHANGED <<prow, crow, holders, pc, up, ups, pkg, listed>> /\ UNCHANGED Off

Drop ==
  /\ Calm /\ sw = "deleted"
  /\ IF ~(Row.ex /\ Row.doom) THEN UNCHANGED <<prow, crow>>
     ELSE IF DropCopy /\ Route = "p" /\ st = "splitting" THEN prow' = NoRow /\ crow' = NoRow
     ELSE SetRow(NoRow)
  /\ sw' = "idle"
  /\ UNCHANGED <<r2, holders, pc, up, ups, pkg, listed>> /\ UNCHANGED Off

\* an hour passes: no row is fresh any more (not while an upload is between its claim and its size)
Tick ==
  /\ (prow.fresh \/ crow.fresh)
  /\ (Claim => up = "idle")
  /\ prow' = [prow EXCEPT !.fresh = FALSE] /\ crow' = [crow EXCEPT !.fresh = FALSE]
  /\ UNCHANGED <<r2, holders, pc, up, ups, pkg, listed, sw>> /\ UNCHANGED Off

\* ---- the parent shard splits ----
StartSplit ==
  /\ Split /\ st = "whole" /\ st' = "splitting"
  /\ UNCHANGED <<prow, crow, mv, crashes, r2, holders, pc, up, ups, pkg, listed, sw>>

Adopt ==
  /\ st = "splitting" /\ mv = "idle" /\ prow.ex
  /\ crow' = IF AbsAdopt \/ ~crow.ex THEN prow ELSE [crow EXCEPT !.sp = @ + prow.sp]
  /\ mv' = "adopted"
  /\ UNCHANGED <<prow, st, crashes, r2, holders, pc, up, ups, pkg, listed, sw>>

LetGo ==
  /\ mv = "adopted" /\ prow' = NoRow /\ mv' = "idle"
  /\ UNCHANGED <<crow, st, crashes, r2, holders, pc, up, ups, pkg, listed, sw>>

\* cut off between the copy and the letting go: the parent's alarm copies the row again
Crash ==
  /\ mv = "adopted" /\ crashes < 1 /\ mv' = "idle" /\ crashes' = crashes + 1
  /\ UNCHANGED <<prow, crow, st, r2, holders, pc, up, ups, pkg, listed, sw>>

Finish ==
  /\ st = "splitting" /\ mv = "idle" /\ ~prow.ex /\ st' = "split"
  /\ UNCHANGED <<prow, crow, mv, crashes, r2, holders, pc, up, ups, pkg, listed, sw>>

Next ==
  \/ \E s \in Spaces : Check(s) \/ CountUp(s) \/ CountDown(s)
  \/ Claims \/ Writes \/ Puts
  \/ PkgCheck \/ PkgList \/ PkgTouch
  \/ Doom \/ Spare \/ Delete \/ Drop \/ Tick
  \/ StartSplit \/ Adopt \/ LetGo \/ Crash \/ Finish

Spec == Init /\ [][Next]_vars

\* 1. what a space or a live package holds is in R2
Safe == (holders # {} \/ pkg = "live") => r2

\* 2. the row answered for counts the spaces that hold the chunk (none: no row)
Counted == Row.sp = Cardinality(holders)
=============================================================================
