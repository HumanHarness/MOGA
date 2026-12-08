------------------------------- MODULE Share -------------------------------
\* A project's public link, kept in the project's own room (hub/room-share.ts, docs/decisions/hub.md#public-shares):
\* its secret, whether MOGA took it down, the owner's plan, the people opening it and the viewers following the room.
\* The link is reached by the room's id and checked by its secret (sh_<room id>.<secret>), so the room alone decides.
\* Three guards, each a constant so a config can turn one off and show what it is for:
\*   Rotate   resetting a link mints a new secret, and sharing again after a stop mints one too: an ended link never
\*            comes back
\*   Gate     an open reads and counts in one turn of the room (a Durable Object's input gate: nothing else runs while
\*            it awaits its own storage), so a visitor opening twice at once is counted once
\*   Recheck  a viewer following the room is checked again before a change reaches it once its last check is a minute
\*            old, so an ended, taken-down or unpaid link stops showing changes within a minute
EXTENDS Naturals, FiniteSets

CONSTANTS Rotate, Gate, Recheck, Visitors, Requests, MaxSecret

VARIABLES cur, last, nextS, ended, down, paid, follow, stale, seen, uniq, pend, pendNew, bad

vars == <<cur, last, nextS, ended, down, paid, follow, stale, seen, uniq, pend, pendNew, bad>>
Reqs == Visitors \X Requests

Init ==
  /\ cur = 0              \* the live secret (0: not shared)
  /\ last = 0             \* the secret before the last stop
  /\ nextS = 1
  /\ ended = {}           \* secrets their owner ended (stop, reset): none may open again
  /\ down = FALSE         \* MOGA took the link down
  /\ paid = TRUE          \* the owner's space may share now (plan, organization policy)
  /\ follow = [v \in Visitors |-> 0]      \* the secret a viewer follows the room with (0: not following)
  /\ stale = [v \in Visitors |-> FALSE]   \* its last check is a minute old
  /\ seen = {}            \* visitors counted today
  /\ uniq = 0             \* today's distinct visitors, as the room counts them
  /\ pend = [r \in Reqs |-> 0]            \* an open between its read and its write (Gate off): the secret
  /\ pendNew = [r \in Reqs |-> FALSE]
  /\ bad = "none"

Valid(s) == s # 0 /\ s = cur /\ ~down /\ paid
Mint == nextS <= MaxSecret

Share ==
  /\ cur = 0
  /\ IF Rotate \/ last = 0
       THEN Mint /\ cur' = nextS /\ nextS' = nextS + 1
       ELSE cur' = last /\ UNCHANGED nextS
  /\ UNCHANGED <<last, ended, down, paid, follow, stale, seen, uniq, pend, pendNew, bad>>
Reset ==
  /\ cur # 0 /\ ended' = ended \cup {cur}
  /\ IF Rotate THEN Mint /\ cur' = nextS /\ nextS' = nextS + 1 ELSE UNCHANGED <<cur, nextS>>
  /\ UNCHANGED <<last, down, paid, follow, stale, seen, uniq, pend, pendNew, bad>>
Stop ==
  /\ cur # 0 /\ ended' = ended \cup {cur} /\ last' = cur /\ cur' = 0
  /\ UNCHANGED <<nextS, down, paid, follow, stale, seen, uniq, pend, pendNew, bad>>
TakeDown == /\ down' = ~down /\ UNCHANGED <<cur, last, nextS, ended, paid, follow, stale, seen, uniq, pend, pendNew, bad>>
Lapse == /\ paid' = ~paid /\ UNCHANGED <<cur, last, nextS, ended, down, follow, stale, seen, uniq, pend, pendNew, bad>>

\* anyone holding a secret that was ever handed out opens the link: the room counts them and they follow it
Opened(v, s, new) ==
  /\ bad' = IF s \in ended THEN "ended link opened" ELSE IF ~Valid(s) THEN "dead link opened" ELSE bad
  /\ seen' = seen \cup {v} /\ uniq' = uniq + (IF new THEN 1 ELSE 0)
  /\ follow' = [follow EXCEPT ![v] = s] /\ stale' = [stale EXCEPT ![v] = FALSE]
Open(r, s) ==
  /\ Gate /\ pend[r] = 0 /\ Valid(s) /\ Opened(r[1], s, r[1] \notin seen)
  /\ UNCHANGED <<cur, last, nextS, ended, down, paid, pend, pendNew>>
OpenRead(r, s) ==
  /\ ~Gate /\ pend[r] = 0 /\ Valid(s)
  /\ pend' = [pend EXCEPT ![r] = s] /\ pendNew' = [pendNew EXCEPT ![r] = r[1] \notin seen]
  /\ UNCHANGED <<cur, last, nextS, ended, down, paid, follow, stale, seen, uniq, bad>>
\* the write after the read: the link checked again in the same step, as a room awaiting storage does
OpenWrite(r) ==
  /\ pend[r] # 0 /\ pend' = [pend EXCEPT ![r] = 0] /\ pendNew' = [pendNew EXCEPT ![r] = FALSE]
  /\ IF Valid(pend[r]) THEN Opened(r[1], pend[r], pendNew[r]) ELSE UNCHANGED <<follow, stale, seen, uniq, bad>>
  /\ UNCHANGED <<cur, last, nextS, ended, down, paid>>

\* a minute passes for a follower
Tick(v) == /\ follow[v] # 0 /\ ~stale[v] /\ stale' = [stale EXCEPT ![v] = TRUE]
           /\ UNCHANGED <<cur, last, nextS, ended, down, paid, follow, seen, uniq, pend, pendNew, bad>>
\* the room applies a change and sends it to a follower
Deliver(v) ==
  /\ follow[v] # 0
  /\ IF Recheck /\ stale[v]
       THEN IF Valid(follow[v])
              THEN stale' = [stale EXCEPT ![v] = FALSE] /\ UNCHANGED <<follow, bad>>
              ELSE follow' = [follow EXCEPT ![v] = 0] /\ stale' = [stale EXCEPT ![v] = FALSE] /\ UNCHANGED bad
       ELSE /\ bad' = IF stale[v] /\ ~Valid(follow[v]) THEN "change past a minute on a dead link" ELSE bad
            /\ UNCHANGED <<follow, stale>>
  /\ UNCHANGED <<cur, last, nextS, ended, down, paid, seen, uniq, pend, pendNew>>
Leave(v) == /\ follow[v] # 0 /\ follow' = [follow EXCEPT ![v] = 0] /\ stale' = [stale EXCEPT ![v] = FALSE]
            /\ UNCHANGED <<cur, last, nextS, ended, down, paid, seen, uniq, pend, pendNew, bad>>

Secrets == 1..MaxSecret
Next == Share \/ Reset \/ Stop \/ TakeDown \/ Lapse
        \/ (\E r \in Reqs, s \in Secrets : Open(r, s) \/ OpenRead(r, s))
        \/ (\E r \in Reqs : OpenWrite(r))
        \/ (\E v \in Visitors : Tick(v) \/ Deliver(v) \/ Leave(v))

Spec == Init /\ [][Next]_vars

TypeOK == cur \in 0..MaxSecret /\ nextS \in 1..(MaxSecret + 1) /\ ended \subseteq Secrets /\ uniq \in Nat
\* a link its owner ended (stopped or reset) never opens again, and none opens while taken down or unpaid
NoDeadOpen == bad \notin {"ended link opened", "dead link opened"}
\* a follower of an ended, taken-down or unpaid link hears no change once its last check is a minute old
NoLateChange == bad # "change past a minute on a dead link"
\* each visitor is counted once a day, however many times at once they open the link
CountedOnce == uniq = Cardinality(seen)
=============================================================================
