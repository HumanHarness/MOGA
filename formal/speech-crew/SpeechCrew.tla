----------------------------- MODULE SpeechCrew -----------------------------
\* The readers of a transcription (ops/speech/crew.ts): each loads the model, then reads a segment at a time. More are
\* started and let go as the work asks (resize), one can fail at any moment (its memory, its file), and the
\* transcription can be stopped (end). So:
\*
\*   Once      a segment is on one reader at most, and never waits while one reads it
\*   Settles   every segment asked for is heard or fails, as long as readers load and answer
\*
\* PassOn = FALSE: a reader that fails takes its segment with it. EndTells = FALSE: end lets readers go without failing
\* what they read, so whoever waits for it waits for good. Settles fails in both.
EXTENDS Naturals, FiniteSets

CONSTANTS Segments, Readers, MaxFails, MaxResizes, PassOn, EndTells

VARIABLES
  seg,      \* "new" | "waiting" | "reading" | "heard" | "failed"
  reader,   \* "none" | "loading" | "ready" | "gone"
  on,       \* the segment a reader has, or 0
  want,     \* how many may read
  over,     \* the transcription was stopped
  fails, resizes

vars == <<seg, reader, on, want, over, fails, resizes>>

Staying(r) == {x \in Readers : r[x] \in {"loading", "ready"}}
Fresh(r) == {x \in Readers : r[x] = "none"}

Init == /\ seg = [s \in Segments |-> "new"]
        /\ \E x \in Readers : reader = [y \in Readers |-> IF y = x THEN "loading" ELSE "none"]
        /\ on = [r \in Readers |-> 0] /\ want = 1 /\ over = FALSE /\ fails = 0 /\ resizes = 0

\* asked for, and a reader started when none is left
Ask(s) == /\ ~over /\ seg[s] = "new" /\ (Staying(reader) # {} \/ Fresh(reader) # {})
          /\ seg' = [seg EXCEPT ![s] = "waiting"]
          /\ IF Staying(reader) = {} THEN \E x \in Fresh(reader) : reader' = [reader EXCEPT ![x] = "loading"] ELSE UNCHANGED reader
          /\ UNCHANGED <<on, want, over, fails, resizes>>

Resize(n) == /\ ~over /\ resizes < MaxResizes /\ n # want
             /\ Cardinality(Staying(reader)) + Cardinality(Fresh(reader)) >= n
             /\ want' = n /\ resizes' = resizes + 1
             /\ LET short == IF n > Cardinality(Staying(reader)) THEN n - Cardinality(Staying(reader)) ELSE 0 IN
                  \E new \in SUBSET Fresh(reader) :
                    Cardinality(new) = short /\ reader' = [x \in Readers |-> IF x \in new THEN "loading" ELSE reader[x]]
             /\ UNCHANGED <<seg, on, over, fails>>

Load(r) == reader[r] = "loading" /\ reader' = [reader EXCEPT ![r] = "ready"] /\ UNCHANGED <<seg, on, want, over, fails, resizes>>

\* more than may read: one with nothing to read goes
Leave(r) == /\ reader[r] \in {"loading", "ready"} /\ on[r] = 0 /\ Cardinality(Staying(reader)) > want
            /\ reader' = [reader EXCEPT ![r] = "gone"] /\ UNCHANGED <<seg, on, want, over, fails, resizes>>

Give(r, s) == /\ reader[r] = "ready" /\ on[r] = 0 /\ seg[s] = "waiting" /\ Cardinality(Staying(reader)) <= want
              /\ on' = [on EXCEPT ![r] = s] /\ seg' = [seg EXCEPT ![s] = "reading"]
              /\ UNCHANGED <<reader, want, over, fails, resizes>>

Answer(r) == /\ reader[r] = "ready" /\ on[r] # 0
             /\ seg' = [seg EXCEPT ![on[r]] = "heard"] /\ on' = [on EXCEPT ![r] = 0]
             /\ UNCHANGED <<reader, want, over, fails, resizes>>

\* one fails: its segment waits for another; with none left all that waits fails
Fail(r) == /\ reader[r] \in {"loading", "ready"} /\ fails < MaxFails /\ fails' = fails + 1
           /\ LET left == Staying(reader) \ {r}
                  back == IF on[r] # 0 /\ PassOn THEN [seg EXCEPT ![on[r]] = "waiting"] ELSE seg IN
                /\ reader' = [reader EXCEPT ![r] = "gone"] /\ on' = [on EXCEPT ![r] = 0]
                /\ want' = IF left = {} THEN 1 ELSE Cardinality(left)
                /\ seg' = IF left = {} THEN [s \in Segments |-> IF back[s] = "waiting" THEN "failed" ELSE back[s]] ELSE back
           /\ UNCHANGED <<over, resizes>>

End == /\ ~over /\ over' = TRUE
       /\ reader' = [r \in Readers |-> IF reader[r] = "none" THEN "none" ELSE "gone"] /\ on' = [r \in Readers |-> 0]
       /\ seg' = [s \in Segments |-> IF seg[s] = "waiting" \/ (seg[s] = "reading" /\ EndTells) THEN "failed" ELSE seg[s]]
       /\ UNCHANGED <<want, fails, resizes>>

Work == \E r \in Readers : Load(r) \/ Leave(r) \/ Answer(r) \/ \E s \in Segments : Give(r, s)
Next == Work \/ End \/ (\E s \in Segments : Ask(s)) \/ (\E n \in 1..3 : Resize(n)) \/ (\E r \in Readers : Fail(r))

Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

Once == \A s \in Segments : Cardinality({r \in Readers : on[r] = s}) <= 1 /\ ((\E r \in Readers : on[r] = s) => seg[s] = "reading")
Settles == \A s \in Segments : seg[s] \in {"waiting", "reading"} ~> seg[s] \in {"heard", "failed"}
=============================================================================
