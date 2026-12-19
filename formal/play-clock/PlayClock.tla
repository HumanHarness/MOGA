------------------------------ MODULE PlayClock ------------------------------
(***************************************************************************)
(* The preview's clock, its frame cache and edits, as the Studio's native *)
(* stage plays a film (studio/ext/moga-native/src/stage.rs render, now;   *)
(* engine/src/playback.rs Playback::now, exact; engine/src/frame_cache.rs; *)
(* docs/decisions/media.md#frame-cache).                                   *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A frame shown from the cache is the frame as it would draw now      *)
(*     (HitIsCurrent).                                                     *)
(*  2. A kept frame is kept under the key of what it drew: one drawn      *)
(*     before an edit is never kept under the edited frame's key          *)
(*     (KeptIsDrawn).                                                      *)
(*  3. Played exact, the film never skips a frame, whether a frame came   *)
(*     from the cache or was drawn (ExactSkipsNone).                       *)
(*                                                                         *)
(* Who acts:                                                               *)
(*  - the display's clock, a film frame at a time (Tick); several ticks   *)
(*    between two draws are a draw that took longer than a frame;          *)
(*  - the stage: at a draw it takes the film frame the clock is in (held  *)
(*    to the one after the frame drawn last, played exact), shows it from  *)
(*    the cache when a frame with its key is kept, else starts drawing it *)
(*    with what the frame shows at that moment, and later finishes: shown, *)
(*    and kept under the key it started with;                              *)
(*  - the person, editing a frame (Edit): what it shows flips between two *)
(*    contents, so an undo is the same action and brings back the old key *)
(*    (a key names what a frame shows, not when it was edited).            *)
(*                                                                         *)
(* A frame's pixels are what it showed when its draw started: an edit     *)
(* during a draw is not in that draw.                                      *)
(*                                                                         *)
(* Each switch turns one part of the design off:                          *)
(*   KeepLast   a frame shown from the cache stays the frame drawn last,  *)
(*              which exact playing holds the film to (not: forgotten, as *)
(*              before 88b2bddc)                                           *)
(*   KeyAtStart a draw is kept under the key it started with (not: the     *)
(*              key the frame has when the draw ends)                     *)
(*   CheckKey   a hit needs the kept key to be the frame's key now (not:  *)
(*              any frame kept at that place)                              *)
(***************************************************************************)
EXTENDS Naturals, Integers, FiniteSets

CONSTANTS
  N,          \* film frames 0..N-1
  Exact,      \* the film plays exact (a layer composition) rather than in real time
  KeepLast, KeyAtStart, CheckKey

None == -1
Frames == 0..N-1
\* a kept frame: where it is, the key it was kept under, the pixels it drew
Entry == [f: Frames, k: {0, 1}, p: {0, 1}]

VARIABLES
  clock,     \* film frames the display's clock has run since the play started
  lag,       \* how far exact playing holds the film behind the clock
  last,      \* the film frame drawn last, None after a seek or before the first draw
  content,   \* what each frame shows now
  cache,     \* kept frames
  drawing,   \* the draw under way: {} or its frame, key and pixels
  shown,     \* the frame shown last, or None
  hitOk,     \* every frame shown from the cache showed what its frame shows
  skipped    \* played exact, a frame was skipped
vars == <<clock, lag, last, content, cache, drawing, shown, hitOk, skipped>>

Init ==
  /\ clock = 0 /\ lag = 0 /\ last = None
  /\ content \in [Frames -> {0, 1}]
  /\ cache = {} /\ drawing = {} /\ shown = None
  /\ hitOk = TRUE /\ skipped = FALSE

\* the film frame the clock is in, held, played exact, to the one after the frame drawn last
Target == IF Exact /\ last # None /\ clock - lag > last + 1 THEN last + 1 ELSE clock - lag
Lag == IF Exact /\ last # None /\ clock - lag > last + 1 THEN clock - (last + 1) ELSE lag

Show(f) ==
  /\ skipped' = (skipped \/ (Exact /\ shown # None /\ f > shown + 1))
  /\ shown' = f

\* the clock runs to three film lengths at most, to keep the model finite: enough for exact playing to fall behind by
\* more than a frame at every frame
Tick ==
  /\ clock - lag < N
  /\ clock < 3 * N
  /\ clock' = clock + 1
  /\ UNCHANGED <<lag, last, content, cache, drawing, shown, hitOk, skipped>>

Hit ==
  /\ drawing = {}
  /\ Target < N
  /\ LET f == Target IN
     \E e \in cache :
       /\ e.f = f
       /\ (CheckKey => e.k = content[f])
       /\ Show(f)
       /\ hitOk' = (hitOk /\ e.p = content[f])
       /\ last' = IF KeepLast THEN f ELSE None
       /\ lag' = Lag
  /\ UNCHANGED <<clock, content, cache, drawing>>

Start ==
  /\ drawing = {}
  /\ Target < N
  /\ LET f == Target IN
     /\ ~\E e \in cache : e.f = f /\ (CheckKey => e.k = content[f])
     /\ drawing' = {[f |-> f, k |-> content[f], p |-> content[f]]}
     /\ lag' = Lag
  /\ UNCHANGED <<clock, last, content, cache, shown, hitOk, skipped>>

Finish ==
  /\ drawing # {}
  /\ \E d \in drawing :
     LET k == IF KeyAtStart THEN d.k ELSE content[d.f]
     IN /\ Show(d.f)
        /\ cache' = {e \in cache : e.f # d.f \/ e.k # k} \cup {[f |-> d.f, k |-> k, p |-> d.p]}
        /\ last' = d.f
  /\ drawing' = {}
  /\ UNCHANGED <<clock, lag, content, hitOk>>

Edit ==
  /\ \E g \in Frames : content' = [content EXCEPT ![g] = 1 - @]
  /\ UNCHANGED <<clock, lag, last, cache, drawing, shown, hitOk, skipped>>

Next == Tick \/ Hit \/ Start \/ Finish \/ Edit
Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ clock \in 0..(3 * N) /\ lag \in 0..(3 * N)
  /\ last \in Frames \cup {None} /\ shown \in Frames \cup {None}
  /\ content \in [Frames -> {0, 1}] /\ cache \subseteq Entry
  /\ drawing \subseteq Entry /\ Cardinality(drawing) <= 1

HitIsCurrent == hitOk
KeptIsDrawn == \A e \in cache : e.k = e.p
ExactSkipsNone == ~skipped
=============================================================================
