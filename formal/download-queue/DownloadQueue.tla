------------------------- MODULE DownloadQueue -------------------------
EXTENDS Naturals, FiniteSets, Sequences
\* ops/download.ts give/connection/run, ops/media-later.ts fetchLater.
\* Two automatic files contend for one background connection. One manual
\* request (now or soon) can interrupt either. Each file has two bytes.
\* Abort and unwind are atomic here. The HTTP test waits for socket close.
CONSTANT Old
Files == {1, 2}
VARIABLES view, wait, open, urgent, saved, seen, terminal, rev, listed, last
Init ==
  /\ view = [i \in Files |-> "queued"]
  /\ wait = <<1,2>> /\ open = {} /\ urgent = "idle"
  /\ saved = {} /\ seen = {} /\ terminal = {}
  /\ rev = [i \in Files |-> 1] /\ listed = rev /\ last = "queued"

Publish(i, ending) ==
  /\ rev' = [rev EXCEPT ![i] = @ + 1]
  /\ listed' = IF ending /\ Old = "history" THEN listed ELSE rev'

Grant ==
  /\ Len(wait) > 0 /\ open = {} /\ urgent # "busy"
  /\ LET i == Head(wait) IN
       /\ view' = [view EXCEPT ![i] = "downloading"]
       /\ open' = {i} /\ wait' = Tail(wait)
       /\ Publish(i,FALSE)
       /\ last' = IF i \in saved /\ Old # "restart" THEN "range" ELSE "start"
  /\ UNCHANGED <<urgent, saved, seen, terminal>>

Byte(i) ==
  /\ i \in open \ seen
  /\ saved' = saved \cup {i} /\ seen' = seen \cup {i}
  /\ Publish(i,FALSE) /\ last' = "byte"
  /\ UNCHANGED <<view, wait, open, urgent, terminal>>

Manual ==
  /\ urgent = "idle" /\ urgent' = "busy"
  /\ IF open = {} \/ Old = "unbounded"
     THEN UNCHANGED <<view, wait, open, rev, listed, saved>>
     ELSE \E i \in open :
            /\ view' = [view EXCEPT ![i] = "queued"]
            /\ wait' = Append(wait,i) /\ open' = {}
            /\ saved' = IF Old = "discard" THEN saved \ {i} ELSE saved
            /\ Publish(i,FALSE)
  /\ UNCHANGED <<seen, terminal, last>>

Release ==
  /\ urgent = "busy" /\ urgent' = "done"
  /\ UNCHANGED <<view, wait, open, saved, seen, terminal, rev, listed, last>>

\* A queued group may finish before the observer hears another byte
\* (studio/features/import-job.ts). Cancel also removes a waiting entry.
End(i, outcome) ==
  /\ i \notin terminal
  /\ outcome = "cancel" \/ i \in seen
  /\ terminal' = terminal \cup {i}
  /\ wait' = SelectSeq(wait, LAMBDA k: k # i)
  /\ open' = open \ {i} /\ saved' = saved \ {i}
  /\ Publish(i,TRUE)
  /\ view' = [view EXCEPT ![i] = outcome]
  /\ last' = IF outcome = "done" /\ i \notin open /\ Old = "noDirect"
             THEN "blocked" ELSE outcome
  /\ UNCHANGED <<urgent, seen>>

Late(i) ==
  /\ i \in terminal
  /\ IF Old = "late" THEN /\ view' = [view EXCEPT ![i] = "downloading"] /\ Publish(i,FALSE)
     ELSE UNCHANGED <<view, rev, listed>>
  /\ UNCHANGED <<wait, open, urgent, saved, seen, terminal, last>>

\* A poll taken one revision ago completes after a newer event. This is
\* the consumer contract in studio/features/watch-download.ts on #2294.
Delayed(i) ==
  /\ rev[i] > 1
  /\ LET incoming == rev[i] - 1 IN
       listed' = IF incoming > listed[i] \/ Old = "arrival"
                 THEN [listed EXCEPT ![i] = incoming] ELSE listed
  /\ UNCHANGED <<view, wait, open, urgent, saved, seen, terminal, rev, last>>

Next == Grant \/ Manual \/ Release \/
        (\E i \in Files : Byte(i) \/ End(i,"cancel") \/ End(i,"done") \/ Late(i) \/ Delayed(i))
Exclusive == Cardinality(open) <= 1 /\ (urgent = "busy" => open = {})
Retained == saved = seen \ terminal
Resume == last = "start" => open \cap seen = {}
FinalRevision == listed = rev
Direct == last # "blocked"
Terminal == \A i \in terminal : view[i] \in {"done","cancel"}
Released == /\ terminal \cap (open \cup saved \cup {wait[k] : k \in DOMAIN wait}) = {}
            /\ Cardinality(open) + Len(wait) + Cardinality(terminal) = 2
=======================================================================
