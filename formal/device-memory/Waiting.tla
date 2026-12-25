------------------------------- MODULE Waiting -------------------------------
(***************************************************************************)
(* Who gets memory that comes free when several wait for it                *)
(* (docs/decisions/resources.md#device). It stands for ops/memory-ledger.ts*)
(* wantMemory, tryFor, aheadMiB and ops/memory-pool.ts tryTake. A borrowing*)
(* that was refused is tried again, and says in its process's file how     *)
(* much it waits for and since when. A borrowing after it leaves that room *)
(* free. That a claim never lends the same room twice is DeviceMemory's    *)
(* and Shared's: here a claim is one step.                                 *)
(*                                                                         *)
(* Who borrows, all of one class but `l`:                                  *)
(*   big    2 units: a render's first page                                 *)
(*   s, t   1 unit, again and again: short ffmpeg runs                     *)
(*   nest   1 unit, then 1 more while it holds the first: a job that       *)
(*          starts an ffmpeg. Refused that, it may use the device's one    *)
(*          place past the budget (reservePlace)                           *)
(*   huge   more than the budget: never met                                *)
(*   l      1 unit for later                                               *)
(*                                                                         *)
(* Each switch turns one part off:                                         *)
(*   Queues   a borrowing leaves room for those before it                  *)
(*   Sweeps   the file of a process that died is taken away                *)
(*   Fits     one larger than the budget holds nobody up                   *)
(*   Ranked   one for later comes after every one a person asked for       *)
(*   Place    the place past the budget                                    *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Who, Queues, Sweeps, Fits, Ranked, Place

Budget == 2
Need(p) == CASE p = "big" -> 2 [] p = "huge" -> 3 [] OTHER -> 1
Most(p) == IF p = "nest" THEN 2 ELSE Need(p)
Again == {"s", "t", "l"}
Rank(p) == IF Ranked /\ p = "l" THEN 1 ELSE 0

VARIABLES
  held,   \* units each holds of the budget
  queue,  \* who waits, the one that waits longest first; a dead process's place stays until it is swept
  alive,
  done,   \* who has had all it came for and does not come again
  placed  \* the place past the budget is taken (only `nest` needs it here)

vars == <<held, queue, alive, done, placed>>

Queued(p) == \E i \in 1..Len(queue) : queue[i] = p
At(p) == CHOOSE i \in 1..Len(queue) : queue[i] = p
Without(p) == SelectSeq(queue, LAMBDA q : q # p)
RECURSIVE Sum(_, _)
Sum(f, S) == IF S = {} THEN 0 ELSE LET x == CHOOSE x \in S : TRUE IN f[x] + Sum(f, S \ {x})
Used == Sum(held, Who)

Before(q, p) ==
  /\ q # p /\ Queued(q) /\ (Fits => Need(q) <= Budget)
  /\ \/ Rank(q) < Rank(p)
     \/ Rank(q) = Rank(p) /\ (~Queued(p) \/ At(q) < At(p))
Ahead(p) == IF Queues THEN Sum([q \in Who |-> Need(q)], {q \in Who : Before(q, p)}) ELSE 0

Init ==
  /\ held = [p \in Who |-> 0] /\ queue = <<>> /\ alive = [p \in Who |-> TRUE]
  /\ done = {} /\ placed = FALSE

Wants(p) == alive[p] /\ p \notin done /\ held[p] < Most(p) /\ ~(p = "nest" /\ placed)
Room(p) == Used + Need(p) + Ahead(p) <= Budget

Take(p) ==
  /\ Wants(p) /\ Room(p)
  /\ held' = [held EXCEPT ![p] = @ + Need(p)] /\ queue' = Without(p)
  /\ UNCHANGED <<alive, done, placed>>

Refused(p) ==
  /\ Wants(p) /\ ~Room(p) /\ ~Queued(p)
  /\ queue' = Append(queue, p)
  /\ UNCHANGED <<held, alive, done, placed>>

UsePlace(p) ==
  /\ Place /\ p = "nest" /\ Wants(p) /\ held[p] > 0 /\ ~Room(p) /\ ~placed
  /\ placed' = TRUE /\ queue' = Without(p)
  /\ UNCHANGED <<held, alive, done>>

\* Work ends once it has all it needs.
End(p) ==
  /\ alive[p] /\ held[p] > 0 /\ (held[p] = Most(p) \/ (p = "nest" /\ placed))
  /\ held' = [held EXCEPT ![p] = 0] /\ placed' = (placed /\ p # "nest")
  /\ done' = IF p \in Again THEN done ELSE done \cup {p}
  /\ UNCHANGED <<queue, alive>>

\* Its claims go with it at once: whoever scans drops them. Its place in the queue is what is asked about here.
Die(p) ==
  /\ alive[p] /\ alive' = [alive EXCEPT ![p] = FALSE]
  /\ held' = [held EXCEPT ![p] = 0] /\ placed' = (placed /\ p # "nest")
  /\ UNCHANGED <<queue, done>>

Sweep(p) ==
  /\ Sweeps /\ ~alive[p] /\ Queued(p) /\ queue' = Without(p)
  /\ UNCHANGED <<held, alive, done, placed>>

Next == \E p \in Who : Take(p) \/ Refused(p) \/ UsePlace(p) \/ End(p) \/ Die(p) \/ Sweep(p)

Try(p) == Take(p) \/ Refused(p)
\* Whoever waits tries again and again, and meets the room only if it is there when it looks.
Spec == Init /\ [][Next]_vars /\ \A p \in Who :
  /\ WF_vars(Try(p)) /\ WF_vars(Take(p)) /\ WF_vars(UsePlace(p)) /\ WF_vars(End(p)) /\ WF_vars(Sweep(p))

TypeOK ==
  /\ held \in [Who -> 0..Budget] /\ alive \in [Who -> BOOLEAN] /\ done \subseteq Who /\ placed \in BOOLEAN
  /\ \A i, j \in 1..Len(queue) : i # j => queue[i] # queue[j]
Within == Used <= Budget
\* What a person asked for is met, or its process has died.
Served == \A p \in Who \ {"huge", "l"} : Queued(p) ~> (~Queued(p) \/ ~alive[p])
\* Work for later takes nothing that one a person asked for waits for.
AskedFirst == [][\A p \in Who \cap {"l"} : held'[p] > held[p] =>
  \A q \in Who \ {"l", "huge"} : Queued(q) => Used' + Need(q) <= Budget]_vars
Finished == \A p \in Who \cap {"big", "nest"} : <>(p \in done \/ ~alive[p])
================================================================================
