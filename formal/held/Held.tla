------------------------------ MODULE Held ------------------------------
(***************************************************************************)
(* Values held under the hand in one Studio window: a slider dragged, a   *)
(* colour picked, a field typed in.                                       *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. A press, the moves and the letting go write a value at most once    *)
(*     (OneWritePerRelease).                                               *)
(*  2. From the first move on, its row and the stage never show anything  *)
(*     older than what the hand set                                        *)
(*     (NoFlashBack): not while the write is on its way, not when an       *)
(*     older write comes back, not before the stage has loaded the write.  *)
(*     A change another device makes meanwhile may show.                   *)
(*  3. At most one value is held at a time (AtMostOneHeld).                *)
(*  4. Once the hand and other devices stop, every value goes back to      *)
(*     idle and the row and the stage show the document (Settles).         *)
(*                                                                         *)
(* Each move and each change from another device makes a new value       *)
(* (clock); writes are answered in the order they were sent.             *)
(*                                                                         *)
(* Code: studio/features/held-value.ts (HELD, holder: hold, commit,        *)
(* cancel), held-param.ts (the param adapter), params.tsx (change: the     *)
(* draft forgotten only while it is still the value written) and           *)
(* preview-stage.ts (tune, untune: the stage keeps the tuned value until   *)
(* it has loaded the write, and an older untune leaves a newer tune).      *)
(* The table here is HELD's.                                               *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Keys,        \* the values a window can hold
    Moves,       \* how many moves the hand makes, in a whole run
    Remotes,     \* how many changes other devices make, in a whole run
    EachMove,    \* TRUE: every move writes (before #643)
    Wait,        \* TRUE: the stage keeps the tuned value until it has loaded the write (untune(written))
    Seq,         \* TRUE: a write coming back forgets the row's draft only while it is still the value written (undraftIf)
    AutoCommit   \* TRUE: holding a value commits the one held before

None == 0

VARIABLES
    st,       \* [Keys -> {"idle", "holding", "writing", "settling"}]
    hand,     \* the value the hand set last
    from,     \* the value the document had as the hold started
    ok,       \* the values the row and the stage may show: since the last move, the hand's and any a change from
              \* another device brought after it; let go unchanged or cancelled, the document's again, as loaded
    draft,    \* the row's draft (None: the row shows the document)
    over,     \* what the stage draws in place of the document (None: the document as loaded)
    doc,      \* the document's value (this copy, after the room)
    loaded,   \* the value the stage has loaded
    seq,      \* the hold's number
    sent,     \* the value last written for it while it is not idle (None: none): a hold started over that write and
              \* cancelled goes back to it
    writes,   \* writes since the press
    flight,   \* writes on their way, answered in the order sent: <<key, seq, value>>
    clock, moves, remotes

vars == <<st, hand, from, ok, draft, over, doc, loaded, seq, sent, writes, flight, clock, moves, remotes>>

Shown(k) == IF draft[k] # None THEN draft[k] ELSE doc[k]
Stage(k) == IF over[k] # None THEN over[k] ELSE loaded[k]

Init ==
    /\ st = [k \in Keys |-> "idle"]
    /\ hand = [k \in Keys |-> 1] /\ from = [k \in Keys |-> 1] /\ ok = [k \in Keys |-> {1}]
    /\ draft = [k \in Keys |-> None] /\ over = [k \in Keys |-> None]
    /\ doc = [k \in Keys |-> 1] /\ loaded = [k \in Keys |-> 1]
    /\ seq = [k \in Keys |-> 0] /\ sent = [k \in Keys |-> None] /\ writes = [k \in Keys |-> 0]
    /\ flight = {} /\ clock = 1 /\ moves = Moves /\ remotes = Remotes

(* With AutoCommit, the value held elsewhere is let go (commit) as another is held. A value changed is one the
   document does not have now (another device may have changed it meanwhile): written. *)
Others(k) == IF AutoCommit THEN {j \in Keys : j # k /\ st[j] = "holding"} ELSE {}
Changed(j) == hand[j] # doc[j]

(* The hand moves a value (hold), to a new value or back to where it started: drawn in the row and on the stage at
   once. Holding a value not holding (idle, or its write still on its way) starts a new hold. *)
Hold(k, v) ==
    LET fresh == st[k] # "holding"
        os == Others(k)
        s == IF fresh THEN seq[k] + 1 ELSE seq[k]
    IN /\ st' = [j \in Keys |-> IF j = k THEN "holding"
                                ELSE IF j \in os THEN (IF Changed(j) THEN "writing" ELSE "idle") ELSE st[j]]
       /\ hand' = [hand EXCEPT ![k] = v]
       /\ from' = [from EXCEPT ![k] = IF fresh THEN Shown(k) ELSE @]
       /\ ok' = [j \in Keys |-> IF j = k THEN {v} ELSE IF j \in os /\ ~Changed(j) THEN ok[j] \cup {doc[j], loaded[j]} ELSE ok[j]]
       /\ draft' = [j \in Keys |-> IF j = k THEN v ELSE IF j \in os /\ ~Changed(j) THEN None ELSE draft[j]]
       /\ over' = [j \in Keys |-> IF j = k THEN v ELSE IF j \in os /\ ~Changed(j) THEN None ELSE over[j]]
       /\ seq' = [seq EXCEPT ![k] = s]
       /\ sent' = [j \in Keys |-> IF j = k THEN (IF st[k] = "idle" THEN None ELSE sent[k])
                                  ELSE IF j \in os /\ Changed(j) THEN hand[j] ELSE IF j \in os THEN None ELSE sent[j]]
       /\ flight' = flight \cup {<<j, seq[j], hand[j]>> : j \in {o \in os : Changed(o)}}
                           \cup (IF EachMove /\ v # from'[k] THEN {<<k, s, v>>} ELSE {})
       /\ writes' = [j \in Keys |-> IF j = k THEN (IF fresh THEN 0 ELSE writes[k]) + (IF EachMove /\ v # from'[k] THEN 1 ELSE 0)
                                    ELSE IF j \in os /\ Changed(j) THEN writes[j] + 1 ELSE writes[j]]
       /\ UNCHANGED <<doc, loaded, remotes>>

Move(k) ==
    /\ moves > 0 /\ moves' = moves - 1 /\ clock' = clock + 1
    /\ Hold(k, clock + 1)

MoveBack(k) ==
    /\ st[k] = "holding" /\ moves > 0 /\ moves' = moves - 1
    /\ Hold(k, from[k])
    /\ UNCHANGED clock

(* The hand lets go (commit): written once when it changed; else the document shows again. *)
Release(k) ==
    /\ st[k] = "holding"
    /\ IF ~Changed(k)
       THEN /\ st' = [st EXCEPT ![k] = "idle"]
            /\ draft' = [draft EXCEPT ![k] = None] /\ over' = [over EXCEPT ![k] = None]
            /\ ok' = [ok EXCEPT ![k] = @ \cup {doc[k], loaded[k]}]
            /\ sent' = [sent EXCEPT ![k] = None]
            /\ UNCHANGED <<flight, writes>>
       ELSE /\ st' = [st EXCEPT ![k] = "writing"]
            /\ flight' = flight \cup {<<k, seq[k], hand[k]>>}
            /\ writes' = [writes EXCEPT ![k] = @ + 1]
            /\ sent' = [sent EXCEPT ![k] = hand[k]]
            /\ UNCHANGED <<draft, over, ok>>
    /\ UNCHANGED <<hand, from, doc, loaded, seq, clock, moves, remotes>>

(* Escape or the control gone (cancel): what showed before the hold shows again. Held again over a write, that is the
   value written while the write is on its way, or the document's once it came back: drawn and settled as that write
   (holding to writing, its seq again). *)
Cancel(k) ==
    /\ st[k] = "holding"
    /\ IF sent[k] = None
       THEN /\ st' = [st EXCEPT ![k] = "idle"]
            /\ draft' = [draft EXCEPT ![k] = None] /\ over' = [over EXCEPT ![k] = None]
            /\ ok' = [ok EXCEPT ![k] = @ \cup {doc[k], loaded[k]}]
            /\ UNCHANGED <<hand, seq>>
       ELSE LET v == IF \E w \in flight : w[1] = k THEN sent[k] ELSE doc[k]
            IN /\ st' = [st EXCEPT ![k] = "writing"]
               /\ hand' = [hand EXCEPT ![k] = v]
               /\ draft' = [draft EXCEPT ![k] = v] /\ over' = [over EXCEPT ![k] = v]
               /\ ok' = [ok EXCEPT ![k] = @ \cup {v}]
               /\ seq' = [seq EXCEPT ![k] = IF \E w \in flight : w[1] = k THEN seq[k] - 1 ELSE seq[k]]
    /\ UNCHANGED <<from, doc, loaded, sent, writes, flight, clock, moves, remotes>>

(* A value writing whose write has come back already (cancelled over it): settled as if it came back now. *)
Resend(k) ==
    /\ st[k] = "writing" /\ ~\E w \in flight : w[1] = k
    /\ st' = [st EXCEPT ![k] = IF Wait THEN "settling" ELSE "idle"]
    /\ over' = IF Wait THEN over ELSE [over EXCEPT ![k] = None]
    /\ draft' = IF Wait THEN draft ELSE [draft EXCEPT ![k] = None]
    /\ UNCHANGED <<hand, from, ok, doc, loaded, seq, sent, writes, flight, clock, moves, remotes>>

(* The oldest write of a value comes back: the document has it (set_param, then the params read again). Its own hold,
   still writing, goes on to settling (Wait) or idle. The row's draft is forgotten when it is still the value written
   (Seq), or whatever it is (no Seq). With no Wait the stage's tune goes too. *)
First(w) == \A o \in flight : o[1] = w[1] => o[2] >= w[2]
WriteDone(w) ==
    /\ w \in flight /\ First(w)
    /\ LET k == w[1]
           mine == w[2] = seq[k] /\ st[k] = "writing" /\ ~\E o \in flight : o # w /\ o[1] = k
           forget == IF Seq THEN draft[k] = w[3] ELSE TRUE
       IN /\ flight' = flight \ {w}
          /\ doc' = [doc EXCEPT ![k] = w[3]]
          /\ st' = IF mine THEN [st EXCEPT ![k] = IF Wait THEN "settling" ELSE "idle"] ELSE st
          /\ draft' = IF forget THEN [draft EXCEPT ![k] = None] ELSE draft
          /\ over' = IF ~Wait /\ (mine \/ ~Seq) THEN [over EXCEPT ![k] = None] ELSE over
          /\ UNCHANGED <<hand, from, ok, loaded, seq, sent, writes, clock, moves, remotes>>

(* The stage loads the document as it is now. *)
Load(k) ==
    /\ loaded[k] # doc[k]
    /\ loaded' = [loaded EXCEPT ![k] = doc[k]]
    /\ UNCHANGED <<st, hand, from, ok, draft, over, doc, seq, sent, writes, flight, clock, moves, remotes>>

(* The stage has loaded the write: it draws the document again (untune's reload, or the next load carrying no tune),
   and the row's draft, if it is still there, goes (drop). *)
Settle(k) ==
    /\ st[k] = "settling" /\ loaded[k] = doc[k]
    /\ st' = [st EXCEPT ![k] = "idle"] /\ over' = [over EXCEPT ![k] = None]
    /\ draft' = [draft EXCEPT ![k] = IF @ = hand[k] THEN None ELSE @]
    /\ sent' = [sent EXCEPT ![k] = None]
    /\ UNCHANGED <<hand, from, ok, doc, loaded, seq, writes, flight, clock, moves, remotes>>

(* Another device changes the value: a new value, which the room sends here, after what the hand set. *)
Remote(k) ==
    /\ remotes > 0
    /\ remotes' = remotes - 1 /\ clock' = clock + 1
    /\ doc' = [doc EXCEPT ![k] = clock + 1]
    /\ ok' = [ok EXCEPT ![k] = @ \cup {clock + 1}]
    /\ UNCHANGED <<st, hand, from, draft, over, loaded, seq, sent, writes, flight, moves>>

Next ==
    \/ \E k \in Keys : Move(k) \/ MoveBack(k) \/ Release(k) \/ Cancel(k) \/ Resend(k) \/ Load(k) \/ Settle(k) \/ Remote(k)
    \/ \E w \in flight : WriteDone(w)

Spec ==
    /\ Init /\ [][Next]_vars
    /\ \A k \in Keys : WF_vars(Release(k)) /\ WF_vars(Resend(k)) /\ WF_vars(Load(k)) /\ WF_vars(Settle(k))
    /\ WF_vars(\E w \in flight : WriteDone(w))

TypeOK ==
    /\ st \in [Keys -> {"idle", "holding", "writing", "settling"}]
    /\ \A k \in Keys : writes[k] \in Nat /\ draft[k] \in Nat /\ over[k] \in Nat /\ ok[k] \subseteq Nat

(* HELD: where a value may go from each state. *)
HELD == [idle |-> {"holding"},
         holding |-> {"holding", "writing", "idle"},
         writing |-> {"settling", "idle", "holding"},
         settling |-> {"idle", "holding"}]
TableOnly == [][\A k \in Keys : st'[k] # st[k] => st'[k] \in HELD[st[k]]]_vars

OneWritePerRelease == \A k \in Keys : writes[k] <= 1

(* The row and the stage show the hand's last value or one another device set after it, never one from before it
   (unless the hold was cancelled): while held, while written, and after. *)
NoFlashBack == \A k \in Keys : Shown(k) \in ok[k] /\ Stage(k) \in ok[k]

AtMostOneHeld == Cardinality({k \in Keys : st[k] = "holding"}) <= 1

Settles == <>[](\A k \in Keys : st[k] = "idle" /\ Shown(k) = doc[k] /\ Stage(k) = doc[k])
=============================================================================
