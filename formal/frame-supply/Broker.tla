------------------------------- MODULE Broker -------------------------------
(***************************************************************************)
(* The device's memory lent by one broker                                 *)
(* (docs/decisions/frame-supply.md#broker): every MOGA process asks it,   *)
(* it lends, asks back and is given back to. Lending.tla is the account    *)
(* kept in a file per process, which this replaces in the long run         *)
(* (decision D1); this is what must hold when the lender is itself a       *)
(* process that can be started twice, die and be started again.            *)
(*                                                                         *)
(* Two clients: "a" keeps frames for later and would fill the budget, "b"  *)
(* is a job a person asks for at any moment. A broker has a term, one more *)
(* than the last; a client is connected to one term or to none.            *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Never two brokers at once (OneBroker).                            *)
(*  2. What is held is within the budget (WithinBudget). The broker alone  *)
(*     cannot promise it: a grant on its way when it died is known to      *)
(*     nobody (NoOverLend, the budget and such a grant).                   *)
(*  3. A broker never counts a client it is connected to for less than    *)
(*     the client holds (BookCovers).                                      *)
(*  4. Nor for more, but for the grant on its way to it: what it was told  *)
(*     of in a `hello` goes back as what it lent does (BookExact).         *)
(*  5. The job is served, or its process died (Served): through a broker  *)
(*     that dies, a client that dies, and frames that must be given back.  *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  OneLock    a broker starts only while none lives                      *)
(*  Rebuild    a new broker lends nothing until the living clients told   *)
(*             it what they hold                                           *)
(*  Fenced     a grant is taken only from the broker connected to now     *)
(*  YieldFirst what is asked back is lent again only once it was given     *)
(*  Offline    with no broker a client takes what the files leave          *)
(*  Hangup     a client whose connection closed is dropped from the book   *)
(*  SaysBack   what a job returns is taken off the book, whichever broker  *)
(*             lent it                                                     *)
(*  Checked    a grant is held once the files leave room for it, and goes  *)
(*             back when they do not                                       *)
(*                                                                         *)
(* Left out: time (the grace a new broker waits is "every living client   *)
(* reconnected"), the broker leaving when idle (to a client it is a       *)
(* broker that died), more than one unit per message, versions (a client  *)
(* that cannot speak to the broker is one that is never connected).       *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Budget, Crashes, Deaths,
          OneLock, Rebuild, Fenced, YieldFirst, Offline, Hangup, SaysBack, Checked

C == {"a", "b"}
Need == [c \in C |-> IF c = "a" THEN Budget ELSE 2]
\* a smaller rank is more pressing: the job is asked, the frames are for later
Rank == [c \in C |-> IF c = "a" THEN 3 ELSE 2]
MaxTerm == Crashes + 1
Terms == 1..MaxTerm

VARIABLES term, live, phase, book, owe, conn, held, done, alive, msgs,
          crashed, died, woke

vars == <<term, live, phase, book, owe, conn, held, done, alive, msgs,
          crashed, died, woke>>

Tot(f) == f["a"] + f["b"]
Min(x, y) == IF x < y THEN x ELSE y
\* the job is asked for at some moment, often after the frames filled the budget
Wants(c) == alive[c] /\ ~done[c] /\ held[c] < Need[c] /\ (c = "b" => woke)

TypeOK ==
  /\ term \in 0..MaxTerm
  /\ live \subseteq Terms
  /\ phase \in [Terms -> {"none", "rebuilding", "open"}]
  /\ book \in [Terms -> [C -> 0..Budget]]
  /\ owe \in [Terms -> [C -> BOOLEAN]]
  /\ conn \in [C -> 0..MaxTerm]
  /\ held \in [C -> 0..Budget]
  /\ done \in [C -> BOOLEAN]
  /\ alive \in [C -> BOOLEAN]
  /\ msgs \subseteq [to : C, term : Terms]
  /\ crashed \in 0..Crashes
  /\ died \in 0..Deaths
  /\ woke \in BOOLEAN

Init ==
  /\ term = 0
  /\ live = {}
  /\ phase = [t \in Terms |-> "none"]
  /\ book = [t \in Terms |-> [c \in C |-> 0]]
  /\ owe = [t \in Terms |-> [c \in C |-> FALSE]]
  /\ conn = [c \in C |-> 0]
  /\ held = [c \in C |-> 0]
  /\ done = [c \in C |-> FALSE]
  /\ alive = [c \in C |-> TRUE]
  /\ msgs = {}
  /\ crashed = 0
  /\ died = 0
  /\ woke = FALSE

(* A person asks for the job. *)
Wake ==
  /\ ~woke
  /\ woke' = TRUE
  /\ UNCHANGED <<term, live, phase, book, owe, conn, held, done, alive, msgs, crashed, died>>

(* A process that finds no broker starts one. *)
Start ==
  /\ term < MaxTerm
  /\ OneLock => live = {}
  /\ \E c \in C : alive[c] /\ conn[c] \notin live
  /\ term' = term + 1
  /\ live' = live \cup {term + 1}
  /\ phase' = [phase EXCEPT ![term + 1] = IF Rebuild THEN "rebuilding" ELSE "open"]
  /\ UNCHANGED <<book, owe, conn, held, done, alive, msgs, crashed, died, woke>>

(* A client sees its broker is gone. *)
Detect(c) ==
  /\ conn[c] # 0
  /\ conn[c] \notin live
  /\ conn' = [conn EXCEPT ![c] = 0]
  /\ UNCHANGED <<term, live, phase, book, owe, held, done, alive, msgs, crashed, died, woke>>

(* A client connects and says what it holds. *)
Connect(c, s) ==
  /\ alive[c]
  /\ conn[c] = 0
  /\ s \in live
  /\ conn' = [conn EXCEPT ![c] = s]
  /\ book' = [book EXCEPT ![s][c] = held[c]]
  /\ UNCHANGED <<term, live, phase, owe, held, done, alive, msgs, crashed, died, woke>>

(* A new broker has heard from every living client and begins to lend. *)
Open(s) ==
  /\ s \in live
  /\ phase[s] = "rebuilding"
  /\ \A c \in C : alive[c] => conn[c] = s
  /\ phase' = [phase EXCEPT ![s] = "open"]
  /\ UNCHANGED <<term, live, book, owe, conn, held, done, alive, msgs, crashed, died, woke>>

(* The broker lends one unit, to the most pressing client that wants. *)
Grant(s, c) ==
  /\ s \in live
  /\ phase[s] = "open"
  /\ conn[c] = s
  /\ Wants(c)
  /\ ~owe[s][c]
  /\ [to |-> c, term |-> s] \notin msgs
  /\ Tot(book[s]) < Budget
  /\ book[s][c] < Need[c]
  /\ \A d \in C : (conn[d] = s /\ Wants(d)) => Rank[d] >= Rank[c]
  /\ book' = [book EXCEPT ![s][c] = @ + 1]
  /\ msgs' = msgs \cup {[to |-> c, term |-> s]}
  /\ UNCHANGED <<term, live, phase, owe, conn, held, done, alive, crashed, died, woke>>

(* A grant arrives: taken if it is from the broker connected to now, and the  *)
(* files, which those without a broker take by, leave room for it.          *)
Receive(m) ==
  /\ m \in msgs
  /\ msgs' = msgs \ {m}
  /\ IF /\ alive[m.to]
        /\ Fenced => m.term = conn[m.to]
        /\ held[m.to] < Need[m.to]
        /\ Checked => Tot(held) < Budget
       THEN /\ held' = [held EXCEPT ![m.to] = @ + 1]
            /\ done' = [done EXCEPT ![m.to] = (m.to = "b" /\ held[m.to] + 1 = Need[m.to]) \/ @]
            /\ UNCHANGED book
       ELSE /\ UNCHANGED <<held, done>>
            /\ book' = IF /\ Checked /\ Tot(held) >= Budget
                          /\ alive[m.to] /\ conn[m.to] = m.term /\ m.term \in live
                          /\ book[m.term][m.to] > 0
                         THEN [book EXCEPT ![m.term][m.to] = @ - 1] ELSE book
  /\ UNCHANGED <<term, live, phase, owe, conn, alive, crashed, died, woke>>

(* No room for a more pressing client: the broker asks frames back. *)
Notify(s, c) ==
  /\ s \in live
  /\ phase[s] = "open"
  /\ conn[c] = s
  /\ alive[c]
  /\ Rank[c] = 3
  /\ book[s][c] > 0
  /\ ~owe[s][c]
  /\ Tot(book[s]) >= Budget
  /\ \E d \in C : conn[d] = s /\ Wants(d) /\ Rank[d] < Rank[c]
  /\ owe' = [owe EXCEPT ![s][c] = TRUE]
  /\ book' = IF YieldFirst THEN book ELSE [book EXCEPT ![s][c] = @ - 1]
  /\ UNCHANGED <<term, live, phase, conn, held, done, alive, msgs, crashed, died, woke>>

(* The client frees what was asked back and says so. *)
Give(c) ==
  /\ alive[c]
  /\ conn[c] \in live
  /\ owe[conn[c]][c]
  /\ held[c] > 0
  /\ held' = [held EXCEPT ![c] = @ - 1]
  /\ owe' = [owe EXCEPT ![conn[c]][c] = FALSE]
  /\ book' = IF YieldFirst /\ book[conn[c]][c] > 0
               THEN [book EXCEPT ![conn[c]][c] = @ - 1] ELSE book
  /\ UNCHANGED <<term, live, phase, conn, done, alive, msgs, crashed, died, woke>>

(* The job is over and returns what it held. *)
Release(c) ==
  /\ alive[c]
  /\ done[c]
  /\ held[c] > 0
  /\ held' = [held EXCEPT ![c] = @ - 1]
  /\ book' = IF SaysBack /\ conn[c] \in live /\ book[conn[c]][c] > 0
               THEN [book EXCEPT ![conn[c]][c] = @ - 1] ELSE book
  /\ UNCHANGED <<term, live, phase, owe, conn, done, alive, msgs, crashed, died, woke>>

(* With no broker a client reads in the files what everyone holds. A grant   *)
(* still on its way to another is in no file yet.                          *)
Alone(c) ==
  /\ conn[c] = 0
  /\ Wants(c)
  /\ Offline => Tot(held) < Budget
  /\ held' = [held EXCEPT ![c] = @ + 1]
  /\ done' = [done EXCEPT ![c] = (c = "b" /\ held[c] + 1 = Need[c]) \/ @]
  /\ UNCHANGED <<term, live, phase, book, owe, conn, alive, msgs, crashed, died, woke>>

(* The broker dies; grants on their way stay on their way. *)
BrokerDies(s) ==
  /\ s \in live
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ live' = live \ {s}
  /\ UNCHANGED <<term, phase, book, owe, conn, held, done, alive, msgs, died, woke>>

(* A client dies with what it holds. *)
ClientDies(c) ==
  /\ alive[c]
  /\ died < Deaths
  /\ died' = died + 1
  /\ alive' = [alive EXCEPT ![c] = FALSE]
  /\ held' = [held EXCEPT ![c] = 0]
  /\ UNCHANGED <<term, live, phase, book, owe, conn, done, msgs, crashed, woke>>

(* The broker sees a dead client's connection close. *)
Drop(s, c) ==
  /\ Hangup
  /\ s \in live
  /\ ~alive[c]
  /\ book[s][c] > 0
  /\ book' = [book EXCEPT ![s][c] = 0]
  /\ owe' = [owe EXCEPT ![s][c] = FALSE]
  /\ UNCHANGED <<term, live, phase, conn, held, done, alive, msgs, crashed, died, woke>>

Next ==
  \/ Start
  \/ Wake
  \/ \E c \in C : Detect(c) \/ Give(c) \/ Release(c) \/ Alone(c) \/ ClientDies(c)
  \/ \E c \in C, s \in Terms : Connect(c, s) \/ Grant(s, c) \/ Notify(s, c) \/ Drop(s, c)
  \/ \E s \in Terms : Open(s) \/ BrokerDies(s)
  \/ \E m \in msgs : Receive(m)

Fair ==
  /\ WF_vars(Start)
  /\ WF_vars(Wake)
  /\ \A c \in C : WF_vars(Detect(c)) /\ WF_vars(Give(c))
  /\ \A c \in C : WF_vars(\E s \in Terms : Connect(c, s))
  /\ \A c \in C : WF_vars(\E s \in Terms : Grant(s, c))
  /\ \A c \in C : WF_vars(\E s \in Terms : Notify(s, c))
  /\ \A c \in C : WF_vars(\E s \in Terms : Drop(s, c))
  /\ WF_vars(\E s \in Terms : Open(s))
  /\ WF_vars(\E m \in msgs : Receive(m))

Spec == Init /\ [][Next]_vars /\ Fair

OneBroker == Cardinality(live) <= 1

WithinBudget == Tot(held) <= Budget

\* each broker that died may leave one grant that was on its way
NoOverLend == Tot(held) <= Budget + crashed

BookCovers == \A c \in C : conn[c] \in live => held[c] <= book[conn[c]][c]

BookExact ==
  \A c \in C : (alive[c] /\ conn[c] \in live) =>
    book[conn[c]][c] <= held[c] + Cardinality({m \in msgs : m.to = c /\ m.term = conn[c]})

Served == <>(done["b"] \/ ~alive["b"])
=============================================================================
