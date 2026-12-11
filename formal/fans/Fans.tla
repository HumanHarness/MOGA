------------------------------ MODULE Fans ------------------------------
\* A favorite kept in its person's space, counted in its package's tally (hub/space-personal.ts, hub/tally.ts,
\* docs/decisions/hub.md#personal-spaces). A person keeps or drops a package in their space, in one step; the space then
\* tells the package's tally, which keeps who keeps it and writes the count to D1's packages.favorites a moment later.
\* The message to the tally can be lost (the Worker cut off), delivered twice, or arrive after a newer one; the package
\* can be deleted and its name taken by a new one. Three guards, each a constant so a config can turn one off:
\*   Outbox   the space keeps what it has not heard the tally take, and its alarm sends it again until it does
\*   Version  each change of a person's favorite has a number the space counts up; the tally takes only a newer one
\*   Born     a favorite names the package by when it was made: the tally forgets the fans of a package made before
\*            it, and ignores a message for one; D1 is written only for the package made then
EXTENDS Naturals, FiniteSets

CONSTANTS Users, MaxToggles, MaxGens, MaxLoss, Outbox, Version, Born

None == [on |-> FALSE, v |-> 0, born |-> 0]
\* nothing owed to the tally
Owed0 == [u |-> "none", on |-> FALSE, v |-> 0, born |-> 0]

VARIABLES fav, ver, out, msgs, acks, tborn, fans, gen, d1, toggles, lost

vars == <<fav, ver, out, msgs, acks, tborn, fans, gen, d1, toggles, lost>>

Init ==
  /\ fav = [u \in Users |-> [on |-> FALSE, born |-> 0]]
  /\ ver = [u \in Users |-> 0]
  /\ out = [u \in Users |-> Owed0]
  /\ msgs = {}
  /\ acks = {}
  /\ tborn = 0
  /\ fans = [u \in Users |-> None]
  /\ gen = 1
  /\ d1 = 0
  /\ toggles = 0
  /\ lost = 0

\* what the count should be: the people whose space keeps the package as it is now
Truth == Cardinality({u \in Users : fav[u].on /\ fav[u].born = gen})

\* a person keeps the package (as it is now) or drops it: one step of their space, which notes what to tell the tally
Toggle(u) ==
  /\ toggles < MaxToggles
  /\ LET on == ~fav[u].on
         b  == IF on THEN gen ELSE fav[u].born
         v  == ver[u] + 1
     IN /\ fav' = [fav EXCEPT ![u] = [on |-> on, born |-> b]]
        /\ ver' = [ver EXCEPT ![u] = v]
        /\ out' = [out EXCEPT ![u] = [u |-> u, on |-> on, v |-> v, born |-> b]]
  /\ toggles' = toggles + 1
  /\ UNCHANGED <<msgs, acks, tborn, fans, gen, d1, lost>>

\* the space sends what it owes the tally (at once, and by its alarm until the tally takes it); without Outbox it sends
\* once and forgets
Send(u) ==
  /\ out[u] # Owed0
  /\ msgs' = msgs \cup {out[u]}
  /\ out' = IF Outbox THEN out ELSE [out EXCEPT ![u] = Owed0]
  /\ UNCHANGED <<fav, ver, acks, tborn, fans, gen, d1, toggles, lost>>

\* a message is lost on the way (the Worker or the tally cut off)
Lose(m) ==
  /\ lost < MaxLoss /\ m \in msgs
  /\ msgs' = msgs \ {m}
  /\ lost' = lost + 1
  /\ UNCHANGED <<fav, ver, out, acks, tborn, fans, gen, d1, toggles>>

\* the tally takes a message, once or again, in any order; it answers that it has it
Deliver(m) ==
  /\ m \in msgs
  /\ IF Born /\ m.born < tborn THEN UNCHANGED <<tborn, fans>>
     ELSE LET fresh == Born /\ m.born > tborn
              base  == IF fresh THEN [u \in Users |-> None] ELSE fans
          IN /\ tborn' = IF fresh THEN m.born ELSE tborn
             /\ fans' = IF Version /\ base[m.u].v >= m.v THEN base
                        ELSE [base EXCEPT ![m.u] = [on |-> m.on, v |-> m.v, born |-> m.born]]
  /\ acks' = acks \cup {<<m.u, m.v>>}
  /\ UNCHANGED <<fav, ver, out, msgs, gen, d1, toggles, lost>>

\* the space hears the tally took the change it owes, and owes nothing (a newer change it still owes stays)
Ack(u) ==
  /\ out[u] # Owed0 /\ <<u, out[u].v>> \in acks
  /\ out' = [out EXCEPT ![u] = Owed0]
  /\ UNCHANGED <<fav, ver, msgs, acks, tborn, fans, gen, d1, toggles, lost>>

\* the tally writes its count to D1: only for the package made when its fans were (WHERE created_at = born)
Flush ==
  /\ LET n == Cardinality({u \in Users : fans[u].on /\ (Born => fans[u].born = tborn)})
     IN d1' = IF ~Born \/ tborn = gen THEN n ELSE d1
  /\ UNCHANGED <<fav, ver, out, msgs, acks, tborn, fans, gen, toggles, lost>>

\* the package is deleted and its name taken by a new one, whose row starts at 0
Remake ==
  /\ gen < MaxGens
  /\ gen' = gen + 1
  /\ d1' = 0
  /\ UNCHANGED <<fav, ver, out, msgs, acks, tborn, fans, toggles, lost>>

Next ==
  \/ \E u \in Users : Toggle(u) \/ Send(u) \/ Ack(u)
  \/ \E m \in msgs : Lose(m) \/ Deliver(m)
  \/ Flush \/ Remake

\* every change owed is sent, the one owed now is delivered and heard, and the tally flushes, eventually
Fair ==
  /\ \A u \in Users : WF_vars(Send(u)) /\ WF_vars(Ack(u))
  /\ \A u \in Users : SF_vars(out[u] # Owed0 /\ Deliver(out[u]))
  /\ WF_vars(Flush)

Spec == Init /\ [][Next]_vars /\ Fair

\* the count on the package's card comes to what the people's spaces keep, and stays there
Settles == <>[](d1 = Truth)
=============================================================================
