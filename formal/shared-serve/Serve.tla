-------------------------------- MODULE Serve --------------------------------
(***************************************************************************)
(* One shared `moga serve` for the local agents of a device                *)
(* (docs/decisions/shared-serve.md): each agent's `moga mcp` only forwards *)
(* its calls to it. This is what must hold when the process the calls run  *)
(* in can be started by two at once, die with calls in it, and be started  *)
(* again. As built: mcp/forward.ts, mcp/door.ts, mcp/server.ts and         *)
(* ops/shared-serve.ts. PutBack.tla is an operation cut off half way.      *)
(*                                                                         *)
(* Two agents, each with one edit to make, each on a project of its own    *)
(* choosing that it may change before it sends. A serve has a number, one  *)
(* more than the last. What an edit did is a commit in the project's       *)
(* history, which outlives every serve.                                    *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Never two serves at once (OneServe).                                *)
(*  2. An edit is committed at most once, however often it is sent         *)
(*     (AppliedOnce).                                                      *)
(*  3. An agent told its edit was made has it in the history, or in a      *)
(*     serve that lives (Truthful).                                        *)
(*  4. An edit lands in the project its agent was on when it sent it, and  *)
(*     one agent's change of project moves no other (OwnProject,           *)
(*     RightProject).                                                      *)
(*  5. Every edit is in the end made and its agent told (Done), through    *)
(*     serves that die and connections that close.                         *)
(*                                                                         *)
(* Switches, each one guard of the design turned off:                      *)
(*  OneLock     a serve starts only while none lives                       *)
(*  ById        a call carries an id the history keeps; one already        *)
(*              committed is answered and not made again                   *)
(*  CommitFirst the answer is sent after the commit                        *)
(*  PerSession  each connection has its own current project                *)
(*  Carried     a call names its project, and sent again it is the same    *)
(*              call; the serve does not take the connection's project     *)
(*              at the moment it gets to it                                *)
(*                                                                         *)
(* Left out: time, more than one call an agent, calls that change nothing  *)
(* (sent again freely), what a commit holds, versions and who may connect. *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS Crashes, Cuts, OneLock, ById, CommitFirst, PerSession, Carried

A == {"a", "b"}
P == {"p", "q"}
MaxInc == Crashes + 2
Incs == 1..MaxInc

VARIABLES inc, live, conn, want, proj, state, target, recv, made, count, on,
          crashed, cuts

vars == <<inc, live, conn, want, proj, state, target, recv, made, count, on,
          crashed, cuts>>

TypeOK ==
  /\ inc \in 0..MaxInc
  /\ live \subseteq Incs
  /\ conn \in [A -> 0..MaxInc]
  /\ want \in [A -> P]
  /\ proj \in [Incs -> [A -> P]]
  /\ state \in [A -> {"idle", "sent", "again", "told"}]
  /\ target \in [A -> P]
  /\ recv \in [Incs -> SUBSET A]
  /\ made \in [Incs -> SUBSET A]
  /\ count \in [A -> 0..3]
  /\ on \in [A -> P \cup {"none"}]
  /\ crashed \in 0..Crashes
  /\ cuts \in 0..Cuts

Init ==
  /\ inc = 0
  /\ live = {}
  /\ conn = [c \in A |-> 0]
  /\ want = [c \in A |-> "p"]
  /\ proj = [s \in Incs |-> [c \in A |-> "p"]]
  /\ state = [c \in A |-> "idle"]
  /\ target = [c \in A |-> "p"]
  /\ recv = [s \in Incs |-> {}]
  /\ made = [s \in Incs |-> {}]
  /\ count = [c \in A |-> 0]
  /\ on = [c \in A |-> "none"]
  /\ crashed = 0
  /\ cuts = 0

(* An agent's forwarder that finds no serve starts one. *)
Start ==
  /\ inc < MaxInc
  /\ OneLock => live = {}
  /\ \E c \in A : conn[c] \notin live
  /\ inc' = inc + 1
  /\ live' = live \cup {inc + 1}
  /\ UNCHANGED <<conn, want, proj, state, target, recv, made, count, on, crashed, cuts>>

(* A forwarder connects and says which project its agent is on. *)
Connect(c, s) ==
  /\ conn[c] \notin live
  /\ s \in live
  /\ conn' = [conn EXCEPT ![c] = s]
  /\ proj' = [proj EXCEPT ![s][c] = want[c]]
  \* no answer comes by a connection that is gone: what was sent is sent again
  /\ state' = [state EXCEPT ![c] = IF @ = "sent" THEN "again" ELSE @]
  /\ UNCHANGED <<inc, live, want, target, recv, made, count, on, crashed, cuts>>

(* An agent changes project, between calls or while one is being sent     *)
(* again. *)
Switch(c, p) ==
  /\ state[c] \in {"idle", "again"}
  /\ conn[c] \in live
  /\ want[c] # p
  /\ want' = [want EXCEPT ![c] = p]
  /\ proj' = [proj EXCEPT ![conn[c]] =
                IF PerSession THEN [@ EXCEPT ![c] = p] ELSE [d \in A |-> p]]
  /\ UNCHANGED <<inc, live, conn, state, target, recv, made, count, on, crashed, cuts>>

(* The agent's edit is sent, the first time or again after a loss. Its    *)
(* project is the one the agent was on when it first sent it.              *)
Send(c) ==
  /\ state[c] \in {"idle", "again"}
  /\ conn[c] \in live
  /\ count[c] < 3
  /\ state' = [state EXCEPT ![c] = "sent"]
  /\ target' = [target EXCEPT ![c] = IF state[c] = "idle" THEN want[c] ELSE @]
  /\ recv' = [recv EXCEPT ![conn[c]] = @ \cup {c}]
  /\ UNCHANGED <<inc, live, conn, want, proj, made, count, on, crashed, cuts>>

(* The serve makes the edit: a commit, unless the history has this call. *)
Apply(s, c) ==
  /\ s \in live
  /\ c \in recv[s]
  /\ c \notin made[s]
  /\ made' = [made EXCEPT ![s] = @ \cup {c}]
  /\ IF ById /\ count[c] > 0
       THEN UNCHANGED <<count, on>>
       ELSE /\ count' = [count EXCEPT ![c] = @ + 1]
            /\ on' = [on EXCEPT ![c] = IF Carried THEN target[c] ELSE proj[s][c]]
  /\ UNCHANGED <<inc, live, conn, want, proj, state, target, recv, crashed, cuts>>

(* The serve answers, on the connection the call came by. *)
Answer(s, c) ==
  /\ s \in live
  /\ c \in recv[s]
  /\ CommitFirst => c \in made[s]
  /\ recv' = [recv EXCEPT ![s] = @ \ {c}]
  /\ state' = [state EXCEPT ![c] = IF conn[c] = s /\ @ = "sent" THEN "told" ELSE @]
  /\ UNCHANGED <<inc, live, conn, want, proj, target, made, count, on, crashed, cuts>>

(* A forwarder whose serve is gone, or whose connection closed, has no    *)
(* answer coming: it will connect and send again.                          *)
Lost(c) ==
  /\ state[c] = "sent"
  /\ conn[c] \notin live
  /\ state' = [state EXCEPT ![c] = "again"]
  /\ UNCHANGED <<inc, live, conn, want, proj, target, recv, made, count, on, crashed, cuts>>

(* The serve dies with what it had not answered. *)
Crash(s) ==
  /\ s \in live
  /\ crashed < Crashes
  /\ crashed' = crashed + 1
  /\ live' = live \ {s}
  /\ recv' = [recv EXCEPT ![s] = {}]
  /\ UNCHANGED <<inc, conn, want, proj, state, target, made, count, on, cuts>>

(* A connection closes with both ends alive; the serve goes on with the   *)
(* call it has.                                                            *)
Cut(c) ==
  /\ conn[c] \in live
  /\ cuts < Cuts
  /\ cuts' = cuts + 1
  /\ conn' = [conn EXCEPT ![c] = 0]
  /\ state' = [state EXCEPT ![c] = IF @ = "sent" THEN "again" ELSE @]
  /\ UNCHANGED <<inc, live, want, proj, target, recv, made, count, on, crashed>>

Next ==
  \/ Start
  \/ \E c \in A : Send(c) \/ Lost(c) \/ Cut(c)
  \/ \E c \in A, s \in Incs : Connect(c, s) \/ Apply(s, c) \/ Answer(s, c)
  \/ \E c \in A, p \in P : Switch(c, p)
  \/ \E s \in Incs : Crash(s)

Fair ==
  /\ WF_vars(Start)
  /\ \A c \in A : WF_vars(Send(c)) /\ WF_vars(Lost(c))
  /\ \A c \in A : WF_vars(\E s \in Incs : Connect(c, s))
  /\ \A c \in A : WF_vars(\E s \in Incs : Apply(s, c))
  /\ \A c \in A : WF_vars(\E s \in Incs : Answer(s, c))

Spec == Init /\ [][Next]_vars /\ Fair

OneServe == Cardinality(live) <= 1

AppliedOnce == \A c \in A : count[c] <= 1

Truthful == \A c \in A :
  state[c] = "told" => (count[c] >= 1 \/ \E s \in live : c \in recv[s])

OwnProject == \A c \in A : conn[c] \in live => proj[conn[c]][c] = want[c]

RightProject == \A c \in A : count[c] >= 1 => on[c] = target[c]

Done == <>(\A c \in A : state[c] = "told")
=============================================================================
