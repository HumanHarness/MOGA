------------------------------ MODULE FrameDisk ------------------------------
(***************************************************************************)
(* The frame cache's two tiers, memory and disk, as the Studio's native    *)
(* stage uses them (engine/src/frame_cache.rs show, draw, want, tend,      *)
(* clear; engine/src/frame_cache/disk.rs keep, want, take_loaded,          *)
(* set_stamp; studio/ext/moga-native/src/stage.rs render). The design is   *)
(* docs/decisions/media.md#frame-cache.                                    *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. HitIsCurrent: once the stage knows the project's files, a frame in  *)
(*     memory, or on disk under their stamp, shows the files as they are.  *)
(*  2. WrittenOnce: no frame is written over the same frame on disk.       *)
(*  3. WrittenAgain: a frame found gone from disk and drawn again is       *)
(*     written again.                                                      *)
(*  4. ReadBack: a frame on disk and not in memory can be asked for.       *)
(*  5. ReadyToPlay: a play pressed after a rest starts on a frame in       *)
(*     memory when the disk had it.                                        *)
(*                                                                         *)
(* A frame's content is the version of the files it was drawn from; its    *)
(* file on disk is named by the frame and the stamp (the files' paths,     *)
(* sizes and times). Files change two ways:                                *)
(*  - overwritten in place (Replace): a new version, and the old one is    *)
(*    gone for good (a stamp names a file's time, so it never comes back); *)
(*    the stage is told later (Tell), and until then may draw from either  *)
(*  - the composition names other files, or the ones it named before       *)
(*    (Switch, an undo): the stage gets the source and its stamp together, *)
(*    and a stamp come back to names the same files as before.             *)
(* Outside this model: a file put back with its old size and time, and a   *)
(* read so slow that the frame is drawn before it comes.                   *)
(*                                                                         *)
(* Each switch turns one part of the design off:                          *)
(*   MarkRead   a frame read back counts as written                        *)
(*   CheckStamp a frame read under an older stamp is not taken in          *)
(*   AskAgain   a frame written may be asked for again, though it was      *)
(*              missing when asked before                                  *)
(*   ForgetGone a frame written whole before it was asked for, and found   *)
(*              missing, counts as not written                             *)
(*   WantPaused the frame at the playhead is asked for while paused too    *)
(*   KeepNames  what was written is remembered by frame and stamp, across  *)
(*              stamps (not: forgotten whenever the stamp moves). Off, no  *)
(*              rule breaks: the stage clears memory with each stamp, so   *)
(*              a frame is read back (MarkRead) before it is shown again   *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Frames, Last, Pending, Prunes, Switches,
  MarkRead, CheckStamp, AskAgain, ForgetGone, WantPaused, KeepNames

VARIABLES file, told, dead, top, mem, disk, written, asked, wq, rq, back, playing, head,
          rested, gone, prunes, switched, twice, never, cold
vars == <<file, told, dead, top, mem, disk, written, asked, wq, rq, back, playing, head,
          rested, gone, prunes, switched, twice, never, cold>>

None == 99
Versions == 0..Last
OnItsWay(f) == \E i \in 1..Len(wq) : wq[i].f = f /\ wq[i].s = told

Init ==
  /\ file = 0 /\ told = 0 /\ dead = {} /\ top = 0
  /\ mem = [f \in Frames |-> None]
  \* opened again: any of the frames may be on disk from before
  /\ \E had \in SUBSET Frames :
       disk = [f \in Frames |-> [s \in Versions |-> IF s = 0 /\ f \in had THEN 0 ELSE None]]
  /\ written = {} /\ asked = {} /\ wq = <<>> /\ rq = <<>> /\ back = <<>>
  /\ playing = FALSE /\ head \in Frames
  /\ rested = FALSE /\ gone = {} /\ prunes = 0 /\ switched = 0
  /\ twice = FALSE /\ never = FALSE /\ cold = FALSE

\* Disk::keep, for a frame of content c
Keep(f, c) ==
  IF <<f, told>> \notin written /\ Len(wq) < Pending
  THEN /\ wq' = Append(wq, [f |-> f, s |-> told, c |-> c])
       /\ written' = written \cup {<<f, told>>}
       /\ asked' = IF AskAgain THEN asked \ {f} ELSE asked
       /\ gone' = gone \ {f}
       /\ twice' = (twice \/ disk[f][told] # None)
  ELSE UNCHANGED <<wq, written, asked, gone, twice>>

Show == /\ mem[head] # None
        /\ Keep(head, mem[head])
        /\ UNCHANGED <<file, told, dead, top, mem, disk, rq, back, playing, head, rested, prunes, switched, never, cold>>

\* drawn from the clip still open, or from the files as they are now; only with no read of it on the way
Draw == /\ mem[head] = None
        /\ \A i \in 1..Len(rq) : rq[i].f # head
        /\ \A i \in 1..Len(back) : back[i].f # head
        /\ (playing \/ WantPaused) => (head \in asked \/ head \in gone)
        /\ \E c \in {told, file} :
             /\ mem' = [mem EXCEPT ![head] = c]
             /\ Keep(head, c)
        /\ never' = (never \/ (head \in gone /\ <<head, told>> \in written))
        /\ UNCHANGED <<file, told, dead, top, disk, rq, back, playing, head, rested, prunes, switched, cold>>

Want(f) ==
  /\ playing \/ (WantPaused /\ f = head)
  /\ mem[f] = None /\ f \notin asked /\ Len(rq) < 2
  /\ asked' = asked \cup {f}
  /\ rq' = Append(rq, [f |-> f, s |-> told, sure |-> <<f, told>> \in written /\ ~OnItsWay(f)])
  /\ UNCHANGED <<file, told, dead, top, mem, disk, written, wq, back, playing, head, rested, gone, prunes, switched, twice, never, cold>>

ReadDone ==
  /\ rq # <<>> /\ Len(back) < 2
  /\ LET r == Head(rq) IN
       back' = Append(back, [f |-> r.f, s |-> r.s, sure |-> r.sure, c |-> disk[r.f][r.s]])
  /\ rq' = Tail(rq)
  /\ UNCHANGED <<file, told, dead, top, mem, disk, written, asked, wq, playing, head, rested, gone, prunes, switched, twice, never, cold>>

WriteDone ==
  /\ wq # <<>>
  /\ LET w == Head(wq) IN disk' = [disk EXCEPT ![w.f][w.s] = w.c]
  /\ wq' = Tail(wq)
  /\ UNCHANGED <<file, told, dead, top, mem, written, asked, rq, back, playing, head, rested, gone, prunes, switched, twice, never, cold>>

\* Disk::take_loaded, FrameCache::tend
Take ==
  /\ back # <<>> /\ back' = Tail(back)
  /\ LET l == Head(back)
         now == l.s = told
     IN IF l.c # None
        THEN /\ asked' = IF now THEN asked \ {l.f} ELSE asked
             /\ written' = IF MarkRead /\ now THEN written \cup {<<l.f, told>>} ELSE written
             /\ mem' = IF mem[l.f] = None /\ (CheckStamp => now) THEN [mem EXCEPT ![l.f] = l.c] ELSE mem
             /\ UNCHANGED gone
        ELSE /\ asked' = IF now /\ <<l.f, told>> \in written THEN asked \ {l.f} ELSE asked
             /\ written' = IF ForgetGone /\ now /\ l.sure /\ ~OnItsWay(l.f) THEN written \ {<<l.f, told>>} ELSE written
             /\ gone' = IF now /\ l.sure /\ disk[l.f][told] = None /\ ~OnItsWay(l.f) THEN gone \cup {l.f} ELSE gone
             /\ UNCHANGED mem
  /\ UNCHANGED <<file, told, dead, top, disk, wq, rq, playing, head, rested, prunes, switched, twice, never, cold>>

Evict(f) == /\ mem[f] # None /\ playing /\ f # head
            /\ mem' = [mem EXCEPT ![f] = None]
            /\ UNCHANGED <<file, told, dead, top, disk, written, asked, wq, rq, back, playing, head, rested, gone, prunes, switched, twice, never, cold>>

\* past the disk's budget the frames used longest ago go
Prune(f) == /\ prunes < Prunes /\ prunes' = prunes + 1
            /\ disk[f][told] # None
            /\ disk' = [disk EXCEPT ![f][told] = None]
            /\ UNCHANGED <<switched, file, told, dead, top, mem, written, asked, wq, rq, back, playing, head, rested, gone, twice, never, cold>>

\* a file overwritten in place: a new version, the old one gone for good
Replace == /\ top < Last /\ file' = top + 1 /\ top' = top + 1 /\ dead' = dead \cup {file}
           /\ UNCHANGED <<told, mem, disk, written, asked, wq, rq, back, playing, head, rested, gone, prunes, switched, twice, never, cold>>

\* Fetched::Stamp: FrameCache::clear, Disk::set_stamp
Forget == /\ mem' = [f \in Frames |-> None]
          /\ written' = IF KeepNames THEN written ELSE {}
          /\ asked' = {} /\ gone' = {} /\ rested' = FALSE

Tell == /\ told # file /\ told' = file /\ Forget
        /\ UNCHANGED <<file, dead, top, disk, wq, rq, back, playing, head, prunes, switched, twice, never, cold>>

\* the composition names files it named before (or others), source and stamp together
Switch == /\ told = file /\ switched < Switches /\ switched' = switched + 1
          /\ \E v \in Versions \ (dead \cup {file}) : v <= top + 1 /\ file' = v /\ told' = v /\ top' = IF v > top THEN v ELSE top
          /\ Forget
          /\ UNCHANGED <<dead, disk, wq, rq, back, playing, head, prunes, switched, twice, never, cold>>

Move == /\ head' \in Frames /\ head' # head /\ rested' = FALSE
        /\ UNCHANGED <<file, told, dead, top, mem, disk, written, asked, wq, rq, back, playing, prunes, switched, gone, twice, never, cold>>

\* paused, with everything the stage asked for come
Rest == /\ ~playing /\ ~rested /\ wq = <<>> /\ rq = <<>> /\ back = <<>> /\ told = file
        /\ ~(WantPaused /\ mem[head] = None /\ head \notin asked)
        /\ rested' = TRUE
        /\ UNCHANGED <<file, told, dead, top, mem, disk, written, asked, wq, rq, back, playing, head, gone, prunes, switched, twice, never, cold>>

Play == /\ ~playing /\ playing' = TRUE
        /\ cold' = (cold \/ (rested /\ told = file /\ mem[head] = None /\ disk[head][told] # None))
        /\ rested' = FALSE
        /\ UNCHANGED <<file, told, dead, top, mem, disk, written, asked, wq, rq, back, head, gone, prunes, switched, twice, never>>

Pause == /\ playing /\ playing' = FALSE
         /\ UNCHANGED <<file, told, dead, top, mem, disk, written, asked, wq, rq, back, head, rested, gone, prunes, switched, twice, never, cold>>

Next == \/ Show \/ Draw \/ ReadDone \/ WriteDone \/ Take \/ Replace \/ Tell \/ Switch \/ Move \/ Rest \/ Play \/ Pause
        \/ \E f \in Frames : Want(f) \/ Evict(f) \/ Prune(f)
Spec == Init /\ [][Next]_vars

HitIsCurrent == told = file =>
  \A f \in Frames : mem[f] \in {None, file} /\ disk[f][file] \in {None, file}
WrittenOnce == ~twice
WrittenAgain == ~never
\* nothing of it on its way, so nothing but another stamp would ever let it be asked for
ReadBack == \A f \in Frames :
  (/\ f \in asked /\ mem[f] = None
   /\ \A i \in 1..Len(rq) : rq[i].f # f
   /\ \A i \in 1..Len(back) : back[i].f # f) => disk[f][told] = None
ReadyToPlay == ~cold
=============================================================================
