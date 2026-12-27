------------------------------ MODULE Places ------------------------------
\* The places heavy work runs in at once (ops/proxy-jobs.ts, ops/cores.ts PLACES): exports and the jobs a person asked
\* for (a transcription, a proxy made by hand) are one class (docs/decisions/resources.md#classes), so they take places
\* in the order they were asked (#3028). Exports come one after another or several at once; one asked job t comes in
\* among them. So:
\*
\*   Overtaken  no export asked after t starts before t: t waits at most for exports already running or asked before it
\*   Served     t runs once it is asked, as long as running work ends
\*
\* RenderPlaces = FALSE is the queue before #3028: an export takes no place and starts at once, and an asked job waits
\* while any export runs. Overtaken fails: every export asked meanwhile goes first.
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS Renders, Places, RenderPlaces

t == "t"
Jobs == Renders \cup {t}

VARIABLES
  state,      \* "idle" | "waiting" | "running" | "done"
  queue,      \* who waits, in the order they were asked
  after,      \* exports asked while t waited
  overtaken   \* of them, those that started while t still waited

vars == <<state, queue, after, overtaken>>

Running == {j \in Jobs : state[j] = "running"}

Init == state = [j \in Jobs |-> "idle"] /\ queue = <<>> /\ after = {} /\ overtaken = 0

Ask(j) ==
  /\ state[j] = "idle"
  /\ after' = IF state[t] = "waiting" THEN after \cup {j} ELSE after
  /\ IF ~RenderPlaces /\ j \in Renders
       THEN /\ state' = [state EXCEPT ![j] = "running"]
            /\ overtaken' = IF state[t] = "waiting" THEN overtaken + 1 ELSE overtaken
            /\ UNCHANGED queue
       ELSE /\ state' = [state EXCEPT ![j] = "waiting"] /\ queue' = Append(queue, j) /\ UNCHANGED overtaken

\* the one asked first takes a free place; before #3028 an asked job also waited for every export to end
Admit ==
  /\ queue # <<>> /\ Cardinality(Running) < Places
  /\ LET j == Head(queue) IN
       /\ (RenderPlaces \/ j \in Renders \/ Running \cap Renders = {})
       /\ state' = [state EXCEPT ![j] = "running"] /\ queue' = Tail(queue)
       /\ overtaken' = IF j \in after /\ state[t] = "waiting" THEN overtaken + 1 ELSE overtaken
       /\ UNCHANGED after

End(j) == state[j] = "running" /\ state' = [state EXCEPT ![j] = "done"] /\ UNCHANGED <<queue, after, overtaken>>

Next == Admit \/ \E j \in Jobs : Ask(j) \/ End(j)

Spec == Init /\ [][Next]_vars /\ WF_vars(Admit) /\ \A j \in Jobs : WF_vars(End(j))

Overtaken == overtaken = 0
Served == state[t] = "waiting" ~> state[t] = "running"
=============================================================================
