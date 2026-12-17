------------------------------- MODULE Tracks -------------------------------
\* The editing of a track composition (docs/decisions/timeline.md §3 to §5; written in TSX, core/tsx-tracks.ts): clips
\* on numbered tracks, each from its first frame to the frame after its last, moved plainly or with overwrite or insert,
\* deleted with ripple, trimmed at the tail with ripple, cut in two; tracks locked and unlocked. What is checked is that
\* every operation keeps the track composition's invariants:
\*
\*   I4  every clip in the composition is on one of its tracks
\*   I5  no two clips of one track overlap
\*   I6  a ripple or an insert keeps the order in time of what it moves, and moves no track whose sync is off but the
\*       one edited
\*   I7  no operation changes what is on a locked track
\*
\* Each guard of the code is a constant, so a config that takes one out shows the invariant it is there for:
\*   LockGuard     an edit that would change a clip on a locked track is refused (core/tsx-tracks.ts unlocked)
\*   SyncGuard     a ripple and an insert move only the edited track and those that sync (tsx-tracks.ts moves)
\*   CutGuard      an insert cuts in two the clip it lands inside and pushes its second part (pushFrom)
\*   OverlapGuard  a plain move onto a busy stretch, or a ripple that would run clips into each other on a track that
\*                syncs, is refused (ops/registry/tsx-tracks.ts finish, overlapIn)
\*   PassGuard     a ripple that closes a gap is refused when it would move a clip of a track that syncs past one that
\*                stays there (a clip in the gap on another track): no overlap is left, but the order changed
\*                (tsx-tracks.ts shiftAfter)
\* Overwrite and insert keep I5 by how they land, so they are checked without that last check, which the operations
\* also make.
EXTENDS Integers, FiniteSets

CONSTANTS Ids, NT, Sync, Max, LockGuard, SyncGuard, CutGuard, OverlapGuard, PassGuard

Tracks == 1..NT
Frames == 0..Max

VARIABLES
  on,      \* per clip id: its track, 0 while it is not in the composition
  lo, hi,  \* per clip id: its first frame and the frame after its last
  locked,  \* the tracks locked
  ok6,     \* ghost: FALSE once a ripple or an insert moved a track it should not have, or changed an order
  ok7      \* ghost: FALSE once an operation changed what is on a track that was locked

vars == <<on, lo, hi, locked, ok6, ok7>>

\* track 1: one clip; track 2 (sync off): one, after it; track 3 (locked): one; one id free for a cut
Init ==
  /\ on = [i \in Ids |-> CASE i = 1 -> 1 [] i = 2 -> 2 [] i = 3 -> 3 [] OTHER -> 0]
  /\ lo = [i \in Ids |-> CASE i = 1 -> 0 [] i = 2 -> 2 [] i = 3 -> 2 [] OTHER -> 0]
  /\ hi = [i \in Ids |-> CASE i = 1 -> 2 [] i = 2 -> 3 [] i = 3 -> 4 [] OTHER -> 0]
  /\ locked = {3}
  /\ ok6 = TRUE
  /\ ok7 = TRUE

In(i) == on[i] # 0
Free == {i \in Ids : ~In(i)}
OnT(t) == {i \in Ids : on[i] = t}
Unlocked(t) == ~LockGuard \/ t \notin locked
\* the tracks a ripple or an insert on track `own` moves
Moves(t, own) == t = own \/ ~SyncGuard \/ t \in Sync

\* what each operation keeps, recorded as it is taken (primed: the composition after it)
\* what is on track t, but the clip the operation is about (which may leave it), is where it was
Same(t, el) ==
  /\ OnT(t) \ {el} = {i \in Ids \ {el} : on'[i] = t}
  /\ \A i \in OnT(t) \ {el} : lo'[i] = lo[i] /\ hi'[i] = hi[i]
Order(el) ==
  \A x, y \in Ids \ {el} :
    (In(x) /\ on[y] = on[x] /\ on'[x] = on[x] /\ on'[y] = on[y] /\ lo[x] < lo[y]) => lo'[x] < lo'[y]
Record(rippled, own, el) ==
  /\ ok7' = (ok7 /\ \A t \in locked : Same(t, 0))
  /\ ok6' = (ok6 /\ (rippled => (\A t \in Tracks \ (Sync \cup {own}) : Same(t, el)) /\ Order(el)))

\* the operations' last check: refused when two clips of a track would overlap (a plain move onto a busy stretch; a
\* ripple that runs what it moves on a track that syncs into what is there)
NoOverlap(o, l, h) == \A x, y \in Ids : (x # y /\ o[x] # 0 /\ o[x] = o[y]) => h[x] <= l[y] \/ h[y] <= l[x]
Fits == OverlapGuard => NoOverlap(on', lo', hi')
\* what a ripple moves earlier lands after the end of everything that stays on its track
NoPass(after, el) == PassGuard => \A y \in after, x \in Ids \ (after \cup {el}) : on[x] = on[y] => lo'[y] >= hi[x]

\* a clip moved by d frames onto track t, landing plainly
Move(i, d, t) ==
  /\ In(i) /\ Unlocked(on[i]) /\ Unlocked(t)
  /\ lo[i] + d \in Frames /\ hi[i] + d \in Frames
  /\ on' = [on EXCEPT ![i] = t]
  /\ lo' = [lo EXCEPT ![i] = lo[i] + d]
  /\ hi' = [hi EXCEPT ![i] = hi[i] + d]
  /\ Fits
  /\ UNCHANGED locked
  /\ Record(FALSE, t, i)

\* ... with overwrite: what lies under it is taken out, trimmed, or cut in two (its second part a new clip)
Overwrite(i, d, t) ==
  LET f == lo[i] + d
      g == hi[i] + d
      under == {x \in OnT(t) \ {i} : lo[x] < g /\ hi[x] > f}
      whole == {x \in under : lo[x] >= f /\ hi[x] <= g}
      mid == {x \in under : lo[x] < f /\ hi[x] > g}
  IN
  /\ In(i) /\ Unlocked(on[i]) /\ Unlocked(t)
  /\ f \in Frames /\ g \in Frames
  /\ \E part \in [mid -> Free] :
       LET made == {part[x] : x \in mid}
           of(p) == CHOOSE x \in mid : part[x] = p
       IN
       /\ on' = [x \in Ids |-> IF x = i THEN t ELSE IF x \in whole THEN 0 ELSE IF x \in made THEN t ELSE on[x]]
       /\ lo' = [x \in Ids |-> IF x = i THEN f ELSE IF x \in made THEN g ELSE IF x \in whole THEN 0
                               ELSE IF x \in under /\ x \notin whole /\ lo[x] >= f THEN g ELSE lo[x]]
       /\ hi' = [x \in Ids |-> IF x = i THEN g ELSE IF x \in made THEN hi[of(x)] ELSE IF x \in whole THEN 0
                               ELSE IF x \in under /\ x \notin whole /\ lo[x] < f THEN f ELSE hi[x]]
  /\ UNCHANGED locked
  /\ Record(FALSE, t, i)

\* ... with insert: what is at or after where it lands, on t and the tracks that sync, goes later by its length; a clip
\* it lands inside is cut there and its second part goes
Insert(i, d, t) ==
  LET f == lo[i] + d
      n == hi[i] - lo[i]
      pushed == {x \in Ids \ {i} : In(x) /\ Moves(on[x], t) /\ hi[x] > f /\ (CutGuard \/ lo[x] >= f)}
      cut == {x \in pushed : lo[x] < f}
  IN
  /\ In(i) /\ Unlocked(on[i]) /\ Unlocked(t)
  /\ f \in Frames /\ f + n \in Frames
  /\ \A x \in pushed : Unlocked(on[x]) /\ hi[x] + n \in Frames
  /\ \E part \in [cut -> Free] :
       /\ \A x, y \in cut : x # y => part[x] # part[y]
       /\ LET made == {part[x] : x \in cut}
              of(p) == CHOOSE x \in cut : part[x] = p
          IN
          /\ on' = [x \in Ids |-> IF x = i THEN t ELSE IF x \in made THEN on[of(x)] ELSE on[x]]
          /\ lo' = [x \in Ids |-> IF x = i THEN f ELSE IF x \in made THEN f + n
                                  ELSE IF x \in pushed /\ x \notin cut THEN lo[x] + n ELSE lo[x]]
          /\ hi' = [x \in Ids |-> IF x = i THEN f + n ELSE IF x \in made THEN hi[of(x)] + n
                                  ELSE IF x \in cut THEN f ELSE IF x \in pushed THEN hi[x] + n ELSE hi[x]]
  /\ UNCHANGED locked
  /\ Record(TRUE, t, i)

\* a ripple delete: what starts at or after its end, on its track and the tracks that sync, moves earlier by its length
RippleDelete(i) ==
  LET n == hi[i] - lo[i]
      after == {x \in Ids \ {i} : In(x) /\ Moves(on[x], on[i]) /\ lo[x] >= hi[i]}
  IN
  /\ In(i) /\ Unlocked(on[i])
  /\ \A x \in after : Unlocked(on[x])
  /\ on' = [on EXCEPT ![i] = 0]
  /\ lo' = [x \in Ids |-> IF x = i THEN 0 ELSE IF x \in after THEN lo[x] - n ELSE lo[x]]
  /\ hi' = [x \in Ids |-> IF x = i THEN 0 ELSE IF x \in after THEN hi[x] - n ELSE hi[x]]
  /\ Fits
  /\ NoPass(after, i)
  /\ UNCHANGED locked
  /\ Record(TRUE, on[i], i)

\* a ripple trim of the tail by d frames: what starts at or after its end moves by as much
RippleTrim(i, d) ==
  LET after == {x \in Ids \ {i} : In(x) /\ Moves(on[x], on[i]) /\ lo[x] >= hi[i]}
  IN
  /\ In(i) /\ Unlocked(on[i])
  /\ hi[i] + d > lo[i] /\ hi[i] + d \in Frames
  /\ \A x \in after : Unlocked(on[x]) /\ lo[x] + d \in Frames /\ hi[x] + d \in Frames
  /\ UNCHANGED on
  /\ lo' = [x \in Ids |-> IF x \in after THEN lo[x] + d ELSE lo[x]]
  /\ hi' = [x \in Ids |-> IF x = i THEN hi[i] + d ELSE IF x \in after THEN hi[x] + d ELSE hi[x]]
  /\ Fits
  /\ (d < 0 => NoPass(after, i))
  /\ UNCHANGED locked
  /\ Record(TRUE, on[i], i)

\* a cut at frame `at`, strictly inside: the second part a new clip on the same track
Split(i, at) ==
  /\ In(i) /\ Unlocked(on[i]) /\ lo[i] < at /\ at < hi[i]
  /\ \E p \in Free :
       /\ on' = [on EXCEPT ![p] = on[i]]
       /\ lo' = [lo EXCEPT ![p] = at]
       /\ hi' = [hi EXCEPT ![i] = at, ![p] = hi[i]]
  /\ UNCHANGED locked
  /\ Record(FALSE, on[i], i)

\* set_track locked: the switch alone changes, nothing on the track
Lock(t) ==
  /\ locked' = IF t \in locked THEN locked \ {t} ELSE locked \cup {t}
  /\ UNCHANGED <<on, lo, hi>>
  /\ Record(FALSE, t, 0)

Shifts == {-1, 1}
Next ==
  \/ \E i \in Ids, t \in Tracks, d \in Shifts \cup {0} : Move(i, d, t) \/ Overwrite(i, d, t) \/ Insert(i, d, t)
  \/ \E i \in Ids : RippleDelete(i)
  \/ \E i \in Ids, d \in {-1, 1} : RippleTrim(i, d)
  \/ \E i \in Ids, at \in Frames : Split(i, at)
  \/ \E t \in {1, 3} : Lock(t)

Spec == Init /\ [][Next]_vars

I4 == \A i \in Ids : on[i] \in 0..NT /\ (In(i) => lo[i] < hi[i] /\ lo[i] \in Frames /\ hi[i] \in Frames)
I5 == NoOverlap(on, lo, hi)
I6 == ok6
I7 == ok7
=============================================================================
