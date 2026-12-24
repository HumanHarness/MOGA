----------------------------- MODULE StageAsks -----------------------------
\* A stage page of no origin asks its Studio for files (runtime/app-fetch.ts), and the Studio reads each and answers by
\* the ask's number (studio/features/stage-asks.ts answerAsk). The preview and every version stage of the comparison
\* (studio/features/compare.tsx) work so on the web. The page is loaded again while reads are out: another version, a
\* composition in the other format, a retry. An answer goes to the page in the frame now, so one asked by the page
\* before reaches the new page, and a number both pages gave would hand it another file's bytes. So:
\*
\*   Right     an ask is answered only with the file it asked for
\*   Settles   every ask of the page that stays is answered
\*
\* PerPage = TRUE: a page numbers its asks from a start of its own. FALSE: every page counts from 1, and Right fails.
EXTENDS Naturals, FiniteSets

CONSTANTS Files, MaxPages, MaxAsks, PerPage

VARIABLES
  page,     \* the page in the frame
  asked,    \* how many asks it has sent
  waiting,  \* its asks out: [id, file]
  reads,    \* asks the Studio is reading, from any page: [id, file]
  got       \* answers taken: [want, file]

vars == <<page, asked, waiting, reads, got>>

Id(p, n) == IF PerPage THEN <<p, n>> ELSE <<0, n>>

Init == page = 1 /\ asked = 0 /\ waiting = {} /\ reads = {} /\ got = {}

Ask == \E f \in Files :
  /\ asked < MaxAsks
  /\ asked' = asked + 1
  /\ waiting' = waiting \cup {[id |-> Id(page, asked + 1), file |-> f]}
  /\ reads' = reads \cup {[id |-> Id(page, asked + 1), file |-> f]}
  /\ UNCHANGED <<page, got>>

\* reads end in any order; an answer whose number the page is not waiting for is passed over
Answer == \E r \in reads :
  /\ reads' = reads \ {r}
  /\ LET mine == {w \in waiting : w.id = r.id} IN
       /\ waiting' = waiting \ mine
       /\ got' = got \cup {[want |-> w.file, file |-> r.file] : w \in mine}
  /\ UNCHANGED <<page, asked>>

Reload == page < MaxPages /\ page' = page + 1 /\ asked' = 0 /\ waiting' = {} /\ UNCHANGED <<reads, got>>

Next == Ask \/ Answer \/ Reload

Spec == Init /\ [][Next]_vars /\ WF_vars(Answer)

Right == \A g \in got : g.want = g.file

Settles == <>[](waiting = {})
=============================================================================
