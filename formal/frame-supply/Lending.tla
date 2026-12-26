------------------------------- MODULE Lending -------------------------------
(***************************************************************************)
(* The device's memory account as several processes borrow from it         *)
(* (docs/decisions/frame-supply.md#account). Today each process reads what *)
(* the others say they hold at most once a second and then takes from its  *)
(* own pool (ops/memory-ledger.ts othersMiB, ops/memory-pool.ts            *)
(* holdMemory; engine/src/memory/device.rs run), a job's first proxy is    *)
(* granted past it (ops/proxy-jobs.ts admit), and a holding whose process  *)
(* died is dropped                                                         *)
(* only by a Node reader (ops/memory-ledger.ts others; device.rs alive).   *)
(* This module is the design that replaces it and, switch by switch, what  *)
(* each part of it is for. Sizes are counted in units of one size.         *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. What is lent stays within the budget: firm holdings within Budget,  *)
(*     everything within Budget + the one ration + the reserve of `now`    *)
(*     (NoOverLend). The overdraft is bounded and said, never silent.      *)
(*  2. What a live process says it holds is at least what it holds (Told), *)
(*     and a process that holds nothing says nothing (IdleClean).          *)
(*  3. What a dead process said is forgotten (DeadForgotten, liveness).    *)
(*  4. The window's `now` borrowing is always granted (NowServed,          *)
(*     liveness), and a job a person asked for is always settled: it       *)
(*     holds, is put on the ration or is refused, and never waits on work  *)
(*     for later (AskedSettled, liveness).                                 *)
(*                                                                         *)
(* Who acts: four processes, each with one borrowing of one class.         *)
(*   w  the Studio's window     now    1 unit                              *)
(*   x  an export               asked  2 units                             *)
(*   y  a transcription         asked  2 units                             *)
(*   b  a bake                  later  1 unit                              *)
(* A process announces what it wants (its file says it, as a claim), reads *)
(* what the others say, and only then holds: two processes that announce   *)
(* at once each see the other, and the weaker one retreats. A read is not  *)
(* atomic with what follows it: `view` is what a process last read.        *)
(*                                                                         *)
(* Each switch turns one part of the design off:                           *)
(*   Announce   a process says what it wants before it reads and holds     *)
(*              (not: reads, then takes from its own pool, as today)       *)
(*   Honest     every holding is said, the ration included (not: a job's   *)
(*              first holding granted without being counted)               *)
(*   Sweep      any live process drops a dead one's file (not: only a Node *)
(*              reader, so none when no Node process runs, as today)       *)
(*   GiveBack   work for later gives back when a job asked for waits       *)
(*   Courtesy   a process reads before it announces, and does not announce *)
(*              while one as pressing or more waits                        *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
  Budget,     \* units the account lends to asked and later work
  Reserve,    \* units past it only a `now` borrowing takes (NOW_RESERVE_GIB)
  Crashes,    \* processes that may die without a word
  Announce, Honest, Sweep, GiveBack, Courtesy

Procs == {"w", "x", "y", "b"}
Rank == [p \in Procs |-> CASE p = "w" -> 1 [] p = "b" -> 3 [] OTHER -> 2]
Need == [p \in Procs |-> IF Rank[p] = 2 THEN 2 ELSE 1]
Idx == [p \in Procs |-> CASE p = "w" -> 1 [] p = "x" -> 2 [] p = "y" -> 3 [] OTHER -> 4]
Ration == 1   \* what a job asked for gets when nothing fits: it goes on, slower

VARIABLES
  st,       \* idle, claimed (announced, not holding), holding, dead
  held,     \* units a process really holds
  said,     \* units its file says (a claim or a holding)
  view,     \* what it last read of the others' files
  fresh,    \* whether it has read since it last announced, retreated or let go
  seen,     \* whether, when it last read, one as pressing or more was waiting
  ration,   \* who is on the ration, or "none"
  died      \* how many died
vars == <<st, held, said, view, fresh, seen, ration, died>>

Sum(f, S) == LET R[s \in SUBSET S] ==
                 IF s = {} THEN 0 ELSE LET p == CHOOSE x \in s : TRUE IN f[p] + R[s \ {p}]
             IN R[S]
\* a `now` borrowing is counted against the reserve alone, and the reserve against nothing else: what the window
\* takes under a hand never makes a job wait, and no job makes it wait
Others(p) == Sum(said, {q \in Procs \ {p} : (Rank[q] = 1) = (Rank[p] = 1)})
Active(p) == st[p] \in {"claimed", "holding"}
Cap(p) == IF Rank[p] = 1 THEN Reserve ELSE Budget
\* p comes before q: more pressing, else already holding, else first by name
Beats(p, q) ==
  \/ Rank[p] < Rank[q]
  \/ Rank[p] = Rank[q] /\ st[p] = "holding" /\ st[q] = "claimed"
  \/ Rank[p] = Rank[q] /\ st[p] = st[q] /\ Idx[p] < Idx[q]
Weakest(p) == \A q \in Procs \ {p} : Active(q) => Beats(q, p)

Init ==
  /\ st = [p \in Procs |-> "idle"] /\ held = [p \in Procs |-> 0] /\ said = [p \in Procs |-> 0]
  /\ view = [p \in Procs |-> 0] /\ fresh = [p \in Procs |-> FALSE] /\ seen = [p \in Procs |-> FALSE] /\ ration = "none" /\ died = 0

\* reads the others' files; with Announce a read after the announcement is what a holding may rest on
Read(p) ==
  /\ st[p] \in {"idle", "claimed"}
  /\ view' = [view EXCEPT ![p] = IF st[p] = "claimed" \/ ~Announce THEN Others(p) ELSE 0]
  /\ fresh' = [fresh EXCEPT ![p] = TRUE]
  /\ seen' = [seen EXCEPT ![p] = \E q \in Procs \ {p} : st[q] = "claimed" /\ Rank[q] <= Rank[p]]
  /\ UNCHANGED <<st, held, said, ration, died>>

\* the design: says what it wants first
Claim(p) ==
  /\ Announce /\ st[p] = "idle"
  /\ Courtesy => fresh[p] /\ ~seen[p]
  /\ st' = [st EXCEPT ![p] = "claimed"]
  /\ said' = [said EXCEPT ![p] = Need[p]]
  /\ fresh' = [fresh EXCEPT ![p] = FALSE]
  /\ UNCHANGED <<held, view, seen, ration, died>>

\* today: takes from its own pool, sized by what it last read
Take(p) ==
  /\ ~Announce /\ st[p] = "idle"
  /\ view[p] + Need[p] <= Cap(p)
  /\ st' = [st EXCEPT ![p] = "holding"]
  /\ held' = [held EXCEPT ![p] = Need[p]]
  /\ said' = [said EXCEPT ![p] = Need[p]]
  /\ UNCHANGED <<view, fresh, seen, ration, died>>

\* what a process read is of no use once it holds, retreats or lets go
Settle(p) ==
  /\ view' = [view EXCEPT ![p] = 0]
  /\ fresh' = [fresh EXCEPT ![p] = FALSE]
  /\ seen' = [seen EXCEPT ![p] = FALSE]

Confirm(p) ==
  /\ st[p] = "claimed" /\ fresh[p]
  /\ view[p] + Need[p] <= Cap(p)
  /\ st' = [st EXCEPT ![p] = "holding"]
  /\ held' = [held EXCEPT ![p] = Need[p]]
  /\ Settle(p)
  /\ UNCHANGED <<said, ration, died>>

Over(p) == st[p] = "claimed" /\ Others(p) + Need[p] > Cap(p)

\* nothing fits and nobody weaker is left to wait for: refused this time
Retreat(p) ==
  /\ Over(p) /\ Weakest(p)
  /\ st' = [st EXCEPT ![p] = "idle"]
  /\ said' = [said EXCEPT ![p] = 0]
  /\ Settle(p)
  /\ UNCHANGED <<held, ration, died>>

\* a job a person asked for goes on with the ration, said like any holding, once no work for later is left to give back
OnRation(p) ==
  /\ Honest /\ Over(p) /\ Weakest(p) /\ Rank[p] = 2 /\ ration = "none"
  /\ st' = [st EXCEPT ![p] = "holding"]
  /\ held' = [held EXCEPT ![p] = Ration]
  /\ said' = [said EXCEPT ![p] = Ration]
  /\ ration' = p
  /\ Settle(p)
  /\ UNCHANGED died

\* the switch off: a job's first holding is granted whatever the pool holds, and not counted
Unsaid(p) ==
  /\ ~Honest /\ Rank[p] = 2 /\ st[p] = "idle"
  /\ st' = [st EXCEPT ![p] = "holding"]
  /\ held' = [held EXCEPT ![p] = Ration]
  /\ UNCHANGED <<said, view, fresh, seen, ration, died>>

Free(p) ==
  /\ st' = [st EXCEPT ![p] = "idle"]
  /\ held' = [held EXCEPT ![p] = 0]
  /\ said' = [said EXCEPT ![p] = 0]
  /\ Settle(p)
  /\ ration' = IF ration = p THEN "none" ELSE ration
  /\ UNCHANGED died

\* the work ends, fails or is stopped
Release(p) == st[p] = "holding" /\ Free(p)

\* work for later gives back when something more pressing waits and does not fit
Yield(p) ==
  /\ GiveBack /\ st[p] = "holding" /\ Rank[p] = 3
  /\ \E q \in Procs : Over(q) /\ Rank[q] < Rank[p]
  /\ Free(p)

\* a process dies: the system takes its memory back, its file stays
Crash(p) ==
  /\ st[p] # "dead" /\ died < Crashes
  /\ st' = [st EXCEPT ![p] = "dead"]
  /\ held' = [held EXCEPT ![p] = 0]
  /\ ration' = IF ration = p THEN "none" ELSE ration
  /\ died' = died + 1
  /\ Settle(p)
  /\ UNCHANGED said

\* any live process that reads the files drops a dead one's
Forget(p) ==
  /\ Sweep /\ st[p] = "dead" /\ said[p] > 0
  /\ \E q \in Procs : st[q] # "dead"
  /\ said' = [said EXCEPT ![p] = 0]
  /\ UNCHANGED <<st, held, view, fresh, seen, ration, died>>

Step(p) == Read(p) \/ Claim(p) \/ Take(p) \/ Confirm(p) \/ Retreat(p) \/ OnRation(p) \/ Unsaid(p)
           \/ Release(p) \/ Yield(p) \/ Crash(p) \/ Forget(p)
Next == \E p \in Procs : Step(p)

\* what a live process does by itself, sooner or later; ending work and dying are never promised
Fair == \A p \in Procs : /\ WF_vars(Read(p)) /\ WF_vars(Confirm(p)) /\ WF_vars(Retreat(p) \/ OnRation(p))
                         /\ WF_vars(Yield(p)) /\ WF_vars(Forget(p))
Spec == Init /\ [][Next]_vars /\ Fair

TypeOK ==
  /\ st \in [Procs -> {"idle", "claimed", "holding", "dead"}]
  /\ held \in [Procs -> 0..2] /\ said \in [Procs -> 0..2]
  /\ view \in [Procs -> 0..8] /\ fresh \in [Procs -> BOOLEAN] /\ seen \in [Procs -> BOOLEAN]
  /\ ration \in Procs \cup {"none"} /\ died \in 0..Crashes

Firm == Sum(held, {p \in Procs : Rank[p] > 1 /\ p # ration})
NoOverLend ==
  /\ Firm <= Budget
  /\ Sum(held, {p \in Procs : Rank[p] = 1}) <= Reserve
  /\ Sum(held, Procs) <= Budget + Ration + Reserve
Told == \A p \in Procs : st[p] # "dead" => said[p] >= held[p]
IdleClean == \A p \in Procs : st[p] = "idle" => held[p] = 0 /\ said[p] = 0

DeadForgotten == \A p \in Procs : (st[p] = "dead" /\ said[p] > 0) ~> (said[p] = 0)
NowServed == (st["w"] = "claimed") ~> (st["w"] \in {"holding", "dead"})
AskedSettled == \A p \in {"x", "y"} : (st[p] = "claimed") ~> (st[p] # "claimed")
=============================================================================
