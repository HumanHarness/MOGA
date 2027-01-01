----------------------------- MODULE VideoShare -----------------------------
(***************************************************************************)
(* One GPU's memory shared by the processes that draw on it               *)
(* (docs/decisions/frame-supply.md#video-share): the Studio with all its  *)
(* windows, an export, a player. VideoMemory.tla is what one of them does *)
(* with the figure it is left; this is how the figure is divided. Sizes    *)
(* are units of one size.                                                  *)
(*                                                                         *)
(* A process holds what it needs (`firm`: its screen, its decoders) and   *)
(* frames kept for later (`later`). Each says both in its entry of the    *)
(* account and reads the others' entries; nothing else passes between      *)
(* them. Reading and deciding are two steps: an entry may change between.  *)
(*                                                                         *)
(*   free        nobody says it                                           *)
(*   asked       a decoder said what it needs, and holds nothing yet      *)
(*   held        taken, after a look that came after the asking           *)
(*   asked back  frames for later beyond what a process may keep          *)
(*   landing     let go, and the GPU has not finished with it             *)
(*   lost        its process died; the next that looks drops the entry    *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. All of it stays within the limit, but for a screen that grew: what *)
(*     a window shows is never refused (Within).                          *)
(*  2. A decoder that asked is answered: it gets its room or decodes in    *)
(*     software; it never waits for good (Answered).                       *)
(*  3. Frames for later never cost a decoder its room (OnlyForNeed).       *)
(*  4. Once nothing moves, everything fits or nothing is kept for later,  *)
(*     and the processes that keep frames have the same share (Settles).   *)
(*                                                                         *)
(* Each switch turns one part of the design off:                           *)
(*   SaysFirst   a decoder says what it needs before it looks             *)
(*   TwoLooks    a process says it will keep more, and keeps it only after *)
(*               another look                                              *)
(*   Lands       what the GPU has not finished with is still said          *)
(*   GivesWay    frames for later make room for what others need           *)
(*   Divides     frames for later are divided (not: who came first has all)*)
(*   Sweeps      a dead process's entry is dropped                         *)
(*   Refuses     what cannot fit is answered (not: waits)                  *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Procs,      \* who runs: "w" the Studio, "p" another that keeps frames, "e" one that only decodes
  Limits,     \* what it may be set to; it starts at the largest
  MaxMoves,   \* how often a need or the limit changes
  Crashes,
  SaysFirst, TwoLooks, Lands, GivesWay, Divides, Sweeps, Refuses

Keepers == Procs \ {"e"}   \* "e" only decodes
Screen == 1
Need == [p \in Procs |-> IF p = "e" THEN 2 ELSE 1]   \* what its decoder takes
Idx == [p \in Procs |-> CASE p = "w" -> 1 [] p = "p" -> 2 [] OTHER -> 3]

VARIABLES
  limit, up, screen, dec,   \* dec: "none", "asked", "held" or "soft"
  later, land, may,         \* frames kept, let go but not finished with, and how many may be kept
  said,                     \* its entry: [need, asks, later]
  view,                     \* what it read of the others, or Unread
  moves, died
vars == <<limit, up, screen, dec, later, land, may, said, view, moves, died>>

Max(a, b) == IF a > b THEN a ELSE b
Min(a, b) == IF a < b THEN a ELSE b
Less(a, b) == IF a > b THEN a - b ELSE 0
Top == CHOOSE l \in Limits : \A m \in Limits : m <= l
Of(f, p) == IF p \in Procs THEN f[p] ELSE 0
Sum(f) == Of(f, "w") + Of(f, "p") + Of(f, "e")
Nothing == [need |-> 0, asks |-> FALSE, later |-> 0, there |-> FALSE]
Unread == [need |-> 99, weaker |-> FALSE, later |-> 0, keepers |-> 0]

Firm(p) == (IF p = "w" THEN screen ELSE 0) + (IF dec[p] = "held" THEN Need[p] ELSE 0)
Firms == Sum([p \in Procs |-> Firm(p)])
Total == Firms + Sum(later) + Sum(land)

Init ==
  /\ limit = Top /\ up = [p \in Procs |-> TRUE] /\ screen = 0
  /\ dec = [p \in Procs |-> "none"]
  /\ later = [p \in Procs |-> 0] /\ land = [p \in Procs |-> 0] /\ may = [p \in Procs |-> 0]
  /\ said = [p \in Procs |-> [Nothing EXCEPT !.there = TRUE]]
  /\ view = [p \in Procs |-> Unread] /\ moves = 0 /\ died = 0

Seen(p) ==
  [need |-> Sum([q \in Procs |-> IF q = p THEN 0 ELSE said[q].need]),
   later |-> Sum([q \in Procs |-> IF q = p THEN 0 ELSE said[q].later]),
   weaker |-> \E q \in Procs : said[q].asks /\ Idx[q] > Idx[p],
   keepers |-> Cardinality({q \in Keepers \ {p} : said[q].there})]

Own(p) == IF dec[p] = "asked" THEN Firm(p) + Need[p] ELSE Firm(p)

\* What a process may keep for later, by what it read, and what it says.
Share(p, v) ==
  LET room == Less(limit, v.need + Own(p))
      fair == IF ~GivesWay THEN Max(may[p], Less(room, v.later))
              ELSE IF Divides THEN room \div (v.keepers + 1)
              ELSE Less(room, v.later)
  IN [may |-> Min(fair, Max(may[p], IF TwoLooks THEN Min(said[p].later, Less(room, v.later)) ELSE fair)),
      said |-> Max(fair, later[p] + (IF Lands THEN land[p] ELSE 0))]

\* A look that would change nothing is left out.
Read(p) ==
  /\ up[p] /\ view[p] = Unread
  /\ dec[p] = "asked" \/ (p \in Keepers /\ Share(p, Seen(p)) # [may |-> may[p], said |-> said[p].later])
  /\ view' = [view EXCEPT ![p] = Seen(p)]
  /\ UNCHANGED <<limit, up, screen, dec, later, land, may, said, moves, died>>

Fits(p) == view[p].need + view[p].later + Own(p) + said[p].later <= limit
\* Even with nothing kept for later it does not fit, and no weaker asker is left that will step back.
Hopeless(p) == view[p].need + Own(p) > limit /\ ~view[p].weaker

\* One whose decoder asked makes room too: what it needs then counts what was asked.
Decide(p) ==
  /\ up[p] /\ p \in Keepers /\ view[p] # Unread
  /\ dec[p] = "asked" => ~Fits(p) /\ ~(Refuses /\ Hopeless(p))
  /\ may' = [may EXCEPT ![p] = Share(p, view[p]).may]
  /\ said' = [said EXCEPT ![p].later = Share(p, view[p]).said]
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, up, screen, dec, later, land, moves, died>>

Ask(p) ==
  /\ up[p] /\ dec[p] \in {"none", "soft"} /\ moves < MaxMoves /\ moves' = moves + 1
  /\ dec' = [dec EXCEPT ![p] = "asked"]
  /\ said' = IF SaysFirst THEN [said EXCEPT ![p].need = @ + Need[p], ![p].asks = TRUE] ELSE said
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, up, screen, later, land, may, died>>

Take(p) ==
  /\ up[p] /\ dec[p] = "asked" /\ view[p] # Unread /\ Fits(p)
  /\ dec' = [dec EXCEPT ![p] = "held"]
  /\ said' = [said EXCEPT ![p].need = Own(p), ![p].asks = FALSE]
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, up, screen, later, land, may, moves, died>>

Refuse(p) ==
  /\ Refuses /\ up[p] /\ dec[p] = "asked" /\ view[p] # Unread /\ Hopeless(p)
  /\ dec' = [dec EXCEPT ![p] = "soft"]
  /\ said' = [said EXCEPT ![p].need = Firm(p), ![p].asks = FALSE]
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, up, screen, later, land, may, moves, died>>

\* One that keeps nothing waits by looking again; what the others keep for later goes as they look.
Wait(p) ==
  /\ up[p] /\ p \notin Keepers /\ dec[p] = "asked" /\ view[p] # Unread /\ ~Fits(p) /\ ~(Refuses /\ Hopeless(p))
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, up, screen, dec, later, land, may, said, moves, died>>

Close(p) ==
  /\ up[p] /\ dec[p] = "held" /\ moves < MaxMoves /\ moves' = moves + 1
  /\ dec' = [dec EXCEPT ![p] = "none"]
  /\ said' = [said EXCEPT ![p].need = IF p = "w" THEN screen ELSE 0]
  /\ UNCHANGED <<limit, up, screen, later, land, may, view, died>>

\* A window opens: shown at once, said at once, whatever the others hold.
Show ==
  /\ "w" \in Procs /\ up["w"] /\ screen = 0 /\ moves < MaxMoves /\ moves' = moves + 1
  /\ screen' = Screen /\ said' = [said EXCEPT !["w"].need = @ + Screen]
  /\ UNCHANGED <<limit, up, dec, later, land, may, view, died>>

Keep(p) ==
  /\ up[p] /\ later[p] + land[p] < may[p]
  /\ later' = [later EXCEPT ![p] = @ + 1]
  /\ UNCHANGED <<limit, up, screen, dec, land, may, said, view, moves, died>>
GiveWay(p) ==
  /\ up[p] /\ later[p] > may[p]
  /\ later' = [later EXCEPT ![p] = @ - 1] /\ land' = [land EXCEPT ![p] = @ + 1]
  /\ UNCHANGED <<limit, up, screen, dec, may, said, view, moves, died>>
Finish(p) ==
  /\ land[p] > 0 /\ land' = [land EXCEPT ![p] = 0]
  /\ UNCHANGED <<limit, up, screen, dec, later, may, said, view, moves, died>>

SetLimit ==
  /\ moves < MaxMoves /\ moves' = moves + 1 /\ limit' \in Limits \ {limit}
  /\ UNCHANGED <<up, screen, dec, later, land, may, said, view, died>>

Crash(p) ==
  /\ up[p] /\ died < Crashes /\ died' = died + 1
  /\ up' = [up EXCEPT ![p] = FALSE] /\ dec' = [dec EXCEPT ![p] = "none"]
  /\ screen' = IF p = "w" THEN 0 ELSE screen
  /\ later' = [later EXCEPT ![p] = 0] /\ land' = [land EXCEPT ![p] = 0] /\ may' = [may EXCEPT ![p] = 0]
  /\ view' = [view EXCEPT ![p] = Unread]
  /\ UNCHANGED <<limit, said, moves>>
Forget(p) ==
  /\ Sweeps /\ ~up[p] /\ said[p].there /\ \E q \in Procs : up[q]
  /\ said' = [said EXCEPT ![p] = Nothing]
  /\ UNCHANGED <<limit, up, screen, dec, later, land, may, view, moves, died>>

Works(p) == Decide(p) \/ Take(p) \/ Refuse(p) \/ Wait(p)
Next ==
  \/ Show \/ SetLimit
  \/ \E p \in Procs : Read(p) \/ Works(p) \/ Ask(p) \/ Close(p) \/ Keep(p) \/ GiveWay(p) \/ Finish(p)
                      \/ Crash(p) \/ Forget(p)
Spec == Init /\ [][Next]_vars
  /\ \A p \in Procs : WF_vars(Read(p)) /\ WF_vars(Works(p)) /\ WF_vars(Keep(p)) /\ WF_vars(GiveWay(p))
                      /\ WF_vars(Finish(p)) /\ WF_vars(Forget(p))

TypeOK ==
  /\ limit \in Limits /\ dec \in [Procs -> {"none", "asked", "held", "soft"}]
  /\ later \in [Procs -> 0..Top] /\ land \in [Procs -> 0..Top] /\ may \in [Procs -> 0..Top]

\* For one limit: a lower one is met as Settles says.
Within == Cardinality(Limits) = 1 => Total <= limit + Screen
Answered == \A p \in Procs : (dec[p] = "asked") ~> (dec[p] # "asked")
OnlyForNeed == [][\A p \in Procs : Refuse(p) => view[p].need + Own(p) > limit]_vars

Still == moves = MaxMoves
Kept(p) == later[p] + land[p]
Room == Less(limit, Firms)
Fair == \A p \in Keepers : up[p] => later[p] = Room \div Cardinality({q \in Keepers : up[q]})
Settles == <>[](Still => Total <= Max(limit, Firms) /\ Fair)
=============================================================================
