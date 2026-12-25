------------------------------- MODULE TsxOpen -------------------------------
\* A composition in TSX open in a tab (studio/features/tsx-phase.ts, driven by studio/features/tsx-open.ts;
\* docs/decisions/nodes.md TB7). The tab reads the file and writes edits of its layers' nodes (write_tsx_nodes); someone
\* else (live sync, an agent) changes the file too, and the tab is told to read it again. Requests reach the server and
\* answers come back in any order. The tab holds one request in flight at a time: a read asked for while one is in
\* flight is owed and sent after it, edits made meanwhile wait in order. So:
\*
\*   Fresh      once nothing is in flight, owed or waiting, the tab holds the file as it is
\*   NoLost     every edit made is written, refused, or still waiting or in flight: none is dropped
\*   RevUp      the revision (what the preview reloads on) goes up exactly when the text the tab holds changes
\*
\* The file is its version, a number; an edit written makes a new version, as does a change by someone else.
\* OneFlight = FALSE sends a read at once, whatever is in flight: a read answered after a write it was sent before puts
\* the file from before the write back, and Fresh fails.
\*
\* A change is heard after the file has it (a watcher, a live sync message), and the notice reaches the tab later still,
\* carrying the number of the last request sent when it was heard (reread's after). A read sent after that answers the
\* file with the change, so the tab owes none (Skip = "after": a file just opened is read once, not twice).
\* Skip = "flight" passes over a notice whenever a read is in flight: one sent before the change and served before it
\* answers the file without it, and Fresh fails.
EXTENDS Naturals, FiniteSets

CONSTANTS MaxVersion, MaxEdits, OneFlight, Skip

VARIABLES
  file,      \* the file's version on the server
  text,      \* the version the tab holds (0: none read yet)
  rev,       \* the tab's revision
  flight,    \* requests sent, not answered: [n, kind, at] (at: the version the server answered with, 0 until served)
  owed,      \* a read is owed
  queue,     \* edits waiting
  asked,     \* the number of the last request
  lastRead,  \* the number of the last read sent
  notices,   \* changes heard, not yet told to the tab: the number of the last request sent when each was heard
  made, ended

vars == <<file, text, rev, flight, owed, queue, asked, lastRead, notices, made, ended>>

Init == file = 1 /\ text = 0 /\ rev = 0 /\ owed = FALSE /\ queue = 0 /\ made = 0 /\ ended = 0
        /\ asked = 1 /\ lastRead = 1 /\ notices = {} /\ flight = {[n |-> 1, kind |-> "read", at |-> 0]}

Busy == flight /= {}

\* with nothing in flight (OneFlight), the next edit waiting, else the read owed
Send(q, o, a, fl) ==
  IF OneFlight /\ fl /= {} THEN <<q, o, a, fl>>
  ELSE IF q > 0 /\ fl = {} THEN <<q - 1, o, a + 1, fl \cup {[n |-> a + 1, kind |-> "write", at |-> 0]}>>
  ELSE IF o THEN <<q, FALSE, a + 1, fl \cup {[n |-> a + 1, kind |-> "read", at |-> 0]}>>
  ELSE <<q, o, a, fl>>

Do(q, o, a, fl) ==
  LET s == Send(q, o, a, fl) IN
    /\ queue' = s[1] /\ owed' = s[2] /\ asked' = s[3] /\ flight' = s[4]
    \* a read sent: the request numbered asked' is a read
    /\ lastRead' = IF \E r \in s[4] \ fl : r.kind = "read" THEN s[3] ELSE lastRead

\* the person edits a layer's nodes
Edit == /\ made < MaxEdits /\ text > 0 /\ made' = made + 1 /\ Do(queue + 1, owed, asked, flight)
        /\ UNCHANGED <<file, text, rev, notices, ended>>

\* someone else changes the file; the change is heard, the tab told of it later
Other == /\ file < MaxVersion /\ file' = file + 1 /\ notices' = notices \cup {asked}
         /\ UNCHANGED <<text, rev, flight, owed, queue, asked, lastRead, made, ended>>

\* a notice reaches the tab: it reads again unless a read sent since the change was heard has it. One change may be
\* told more than once with the same number: an undo is told at once, and again with the rest of the project
\* (studio/store.ts loadProject)
Notice == \E h \in notices, again \in BOOLEAN :
  /\ notices' = IF again THEN notices ELSE notices \ {h}
  /\ IF IF Skip = "after" THEN lastRead > h ELSE \E r \in flight : r.kind = "read"
     THEN UNCHANGED <<owed, queue, asked, flight, lastRead>>
     ELSE Do(queue, TRUE, asked, flight)
  /\ UNCHANGED <<file, text, rev, made, ended>>

\* the server serves a request: a read answers the file as it is, a write makes a new version (or is refused)
Serve == \E r \in flight :
  /\ r.at = 0
  /\ \/ r.kind = "read" /\ flight' = (flight \ {r}) \cup {[r EXCEPT !.at = file]} /\ UNCHANGED file
     \/ r.kind = "write" /\ file < MaxVersion /\ file' = file + 1
        /\ flight' = (flight \ {r}) \cup {[r EXCEPT !.at = file + 1]}
     \* refused: the file as it was
     \/ r.kind = "write" /\ flight' = (flight \ {r}) \cup {[r EXCEPT !.at = file]} /\ UNCHANGED file
  /\ UNCHANGED <<text, rev, owed, queue, asked, lastRead, notices, made, ended>>

\* an answer comes back and is taken
Answer == \E r \in flight :
  /\ r.at > 0
  /\ text' = r.at
  /\ rev' = IF r.at = text THEN rev ELSE rev + 1
  /\ ended' = IF r.kind = "write" THEN ended + 1 ELSE ended
  /\ Do(queue, owed, asked, flight \ {r})
  /\ UNCHANGED <<file, notices, made>>

Next == Edit \/ Other \/ Notice \/ Serve \/ Answer

Spec == Init /\ [][Next]_vars

TypeOK == text \in 0..MaxVersion /\ file \in 1..MaxVersion /\ queue \in 0..MaxEdits

Fresh == (flight = {} /\ ~owed /\ queue = 0 /\ notices = {}) => text = file

NoLost == made = ended + queue + Cardinality({r \in flight : r.kind = "write"})

RevUp == [][rev' /= rev <=> text' /= text]_vars
=============================================================================
