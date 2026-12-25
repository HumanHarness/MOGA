------------------------------- MODULE Leave -------------------------------
(***************************************************************************)
(* The one `moga serve` of a MOGA home found, started and left             *)
(* (docs/decisions/shared-serve.md#life; ops/shared-serve.ts,              *)
(* server/shared-serve.ts, cli/serve.ts). Serve.tla takes for granted that *)
(* a serve starts only while none lives; this is how that comes about, and *)
(* what must hold when a serve that nobody uses leaves while a program     *)
(* comes for it.                                                           *)
(*                                                                         *)
(* A serve takes the lock, writes the file, answers, and leaves when it    *)
(* has no request, or dies. A program reads the file and asks the serve in *)
(* it. When that one does not answer and the lock is free, it starts       *)
(* another; when the lock is held it looks again. The desktop app on       *)
(* Windows starts its first without a look at the lock (Direct,            *)
(* studio/features/engine.ts `startDirectly`): a serve that finds the lock *)
(* held ends, and the app then goes on like the others.                    *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Never two serves that hold themselves to be the home's (OneServe).  *)
(*  2. A serve that leaves drops no request it took (NoneDropped).         *)
(*  3. The file, while a serve answers, is that serve's (FileTrue).        *)
(*  4. Every program is in the end answered (Served).                      *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  OneStep   the serve finds nobody uses it and takes no more requests in *)
(*            one step; off, a request comes in between                    *)
(*  LockLast  the lock goes last, after the file; off, it goes first       *)
(*                                                                         *)
(* Left out: time (the ten minutes, the app's end), versions and the       *)
(* handover, which leaves by the same steps.                               *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Crashes, Leaves, OneStep, LockLast, Direct

C == {"a", "b"}
Max == 2 * (Crashes + Leaves + 1) + Cardinality(Direct)
S == 1..Max

VARIABLES phase, lock, file, next, at, on, taken, crashed, leaves, dropped

vars == <<phase, lock, file, next, at, on, taken, crashed, leaves, dropped>>

Phases == {"unborn", "starting", "holds", "up", "decided", "leaving", "gone"}

TypeOK ==
  /\ phase \in [S -> Phases]
  /\ lock \in 0..Max
  /\ file \in 0..Max
  /\ next \in 1..(Max + 1)
  /\ at \in [C -> {"look", "asked", "served"}]
  /\ on \in [C -> 0..Max]
  /\ taken \in [S -> SUBSET C]
  /\ crashed \in 0..Crashes
  /\ leaves \in 0..Leaves
  /\ dropped \in BOOLEAN

Init ==
  /\ phase = [s \in S |-> "unborn"]
  /\ lock = 0
  /\ file = 0
  /\ next = 1
  /\ at = [c \in C |-> "look"]
  /\ on = [c \in C |-> 0]
  /\ taken = [s \in S |-> {}]
  /\ crashed = 0
  /\ leaves = 0
  /\ dropped = FALSE

Answers(s) == s \in S /\ phase[s] \in {"up", "decided"}

(* A program reads the file and asks the serve it names. *)
Ask(c) ==
  /\ at[c] = "look"
  /\ file # 0
  /\ Answers(file)
  /\ at' = [at EXCEPT ![c] = "asked"]
  /\ on' = [on EXCEPT ![c] = file]
  /\ taken' = [taken EXCEPT ![file] = @ \cup {c}]
  /\ UNCHANGED <<phase, lock, file, next, crashed, leaves, dropped>>

(* None answers and the lock is free, or a direct start does not ask: the program starts one. *)
Start(c) ==
  /\ at[c] = "look"
  /\ file = 0 \/ ~Answers(file)
  /\ lock = 0 \/ (c \in Direct /\ on[c] = 0)
  /\ next <= Max
  \* one it started is still on its way: it waits for that
  /\ on[c] \in S => phase[on[c]] \notin {"starting", "holds"}
  /\ phase' = [phase EXCEPT ![next] = "starting"]
  /\ on' = [on EXCEPT ![c] = next]
  /\ next' = next + 1
  /\ UNCHANGED <<lock, file, at, taken, crashed, leaves, dropped>>

(* A serve that starts takes the lock, or finds it held and ends. *)
Take(s) ==
  /\ phase[s] = "starting"
  /\ IF lock = 0
       THEN lock' = s /\ phase' = [phase EXCEPT ![s] = "holds"]
       ELSE UNCHANGED lock /\ phase' = [phase EXCEPT ![s] = "gone"]
  /\ UNCHANGED <<file, next, at, on, taken, crashed, leaves, dropped>>

Publish(s) ==
  /\ phase[s] = "holds"
  /\ file' = s
  /\ phase' = [phase EXCEPT ![s] = "up"]
  /\ UNCHANGED <<lock, next, at, on, taken, crashed, leaves, dropped>>

Answer(s, c) ==
  /\ Answers(s)
  /\ c \in taken[s]
  /\ taken' = [taken EXCEPT ![s] = @ \ {c}]
  /\ at' = [at EXCEPT ![c] = "served"]
  /\ UNCHANGED <<phase, lock, file, next, on, crashed, leaves, dropped>>

(* Nobody uses it: it decides to leave, and takes no more requests. *)
Decide(s) ==
  /\ phase[s] = "up"
  /\ taken[s] = {}
  /\ leaves < Leaves
  /\ leaves' = leaves + 1
  /\ phase' = [phase EXCEPT ![s] = IF OneStep THEN "leaving" ELSE "decided"]
  /\ lock' = IF LockLast THEN lock ELSE 0
  /\ UNCHANGED <<file, next, at, on, taken, crashed, dropped>>

Shut(s) ==
  /\ phase[s] = "decided"
  /\ phase' = [phase EXCEPT ![s] = "leaving"]
  /\ UNCHANGED <<lock, file, next, at, on, taken, crashed, leaves, dropped>>

(* The file goes, then the lock, and the process ends. *)
Go(s) ==
  /\ phase[s] = "leaving"
  /\ phase' = [phase EXCEPT ![s] = "gone"]
  /\ file' = 0
  /\ lock' = IF LockLast THEN 0 ELSE lock
  /\ dropped' = (dropped \/ taken[s] # {})
  /\ taken' = [taken EXCEPT ![s] = {}]
  /\ at' = [c \in C |-> IF c \in taken[s] THEN "look" ELSE at[c]]
  /\ UNCHANGED <<next, on, crashed, leaves>>

(* It dies: the system frees the lock, the file stays, and who had asked it looks again. *)
Crash(s) ==
  /\ phase[s] \in {"starting", "holds", "up", "decided", "leaving"}
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ phase' = [phase EXCEPT ![s] = "gone"]
  /\ lock' = IF lock = s THEN 0 ELSE lock
  /\ taken' = [taken EXCEPT ![s] = {}]
  /\ at' = [c \in C |-> IF c \in taken[s] THEN "look" ELSE at[c]]
  /\ UNCHANGED <<file, next, on, leaves, dropped>>

Next ==
  \/ \E c \in C : Ask(c) \/ Start(c)
  \/ \E s \in S : Take(s) \/ Publish(s) \/ Decide(s) \/ Shut(s) \/ Go(s) \/ Crash(s)
  \/ \E s \in S, c \in C : Answer(s, c)

Fair ==
  /\ \A c \in C : WF_vars(Ask(c)) /\ WF_vars(Start(c))
  /\ \A s \in S : WF_vars(Take(s)) /\ WF_vars(Publish(s)) /\ WF_vars(Shut(s)) /\ WF_vars(Go(s))
  /\ \A s \in S, c \in C : WF_vars(Answer(s, c))

Spec == Init /\ [][Next]_vars /\ Fair

OneServe == Cardinality({s \in S : phase[s] \in {"holds", "up", "decided", "leaving"}}) <= 1

NoneDropped == ~dropped

FileTrue == \A s \in S : phase[s] = "up" => file = s

Served == <>(\A c \in C : at[c] = "served")
=============================================================================
