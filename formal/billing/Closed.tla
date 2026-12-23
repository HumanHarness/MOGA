------------------------------ MODULE Closed ------------------------------
(* What an organization answers to something new (a save, a new project, a  *)
(* move in: hub/projects.ts), over every state Billing.tla reaches. The    *)
(* Hub keeps it only in a state that allows writing and only when it fits. *)
(* A refusal gives the reason (hub/plans.ts closedSpace): the state, for   *)
(* one that may not be written to, whose quota is 0; full, for the others. *)
(*  1. Nothing new is kept unless the state allows it (KeptWhileOpen).     *)
(*  2. A refusal never says full of a space that is closed, nor closed of  *)
(*     one that is full (SaysWhy).                                         *)
EXTENDS Billing

CONSTANTS
    AsksFirst,  \* TRUE: a new project and a move in ask the state first (before: only what adds bytes met the quota)
    SaysClosed  \* TRUE: a refusal by the 0 quota of a closed organization names its state (before: it said full)

VARIABLE last   \* the last thing asked: the state then, whether it was kept, and why not

Sizes == {"nothing", "fits", "toomuch"}  \* what it adds to the space: nothing (all its bytes are there), some, too much

Answer(size, first) ==
    LET open == "write" \in Allows[st] IN
    IF AsksFirst /\ first /\ ~open THEN [st |-> st, kept |-> FALSE, first |-> first, size |-> size, why |-> st]
    ELSE IF size = "nothing" \/ (open /\ size = "fits") THEN [st |-> st, kept |-> TRUE, first |-> first, size |-> size, why |-> "none"]
    ELSE [st |-> st, kept |-> FALSE, first |-> first, size |-> size, why |-> IF SaysClosed /\ ~open THEN st ELSE "full"]

\* first: a new project or a move in; else a save of a project already there
Ask == \E size \in Sizes, first \in BOOLEAN :
    /\ st # "deleted"
    /\ last' = Answer(size, first)
    /\ UNCHANGED vars

InitClosed == Init /\ last = [st |-> "active", kept |-> TRUE, first |-> TRUE, size |-> "fits", why |-> "none"]
NextClosed == (Next /\ UNCHANGED last) \/ Ask
SpecClosed == InitClosed /\ [][NextClosed]_<<vars, last>>

Open == "write" \in Allows[last.st]
\* A save that adds no bytes (a project there going back to an earlier version) is still kept: known, and left out here.
KeptWhileOpen == last.kept => Open \/ (~last.first /\ last.size = "nothing")
SaysWhy == ~last.kept => last.why = IF Open THEN "full" ELSE last.st
============================================================================
