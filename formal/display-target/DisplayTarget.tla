--------------------------- MODULE DisplayTarget ---------------------------
EXTENDS Integers
CONSTANT Guard
VARIABLES high, pos, mode, playing, origin, ok
vars == <<high, pos, mode, playing, origin, ok>>
Modes == {"real", "slow", "loop"}
End == 6
Init == /\ high = -1 /\ pos = 0 /\ origin = 0 /\ playing = TRUE
        /\ mode \in Modes /\ ok = TRUE

\* Half-frame units. A normal tick advances two, slow advances one.
\* A target may repeat, regress, or be a render-time fallback.
Draw(t, card) ==
    LET h == IF Guard /\ t < high THEN high ELSE t
        elapsed == IF high = -1 THEN 0 ELSE h - high
        correction == card /\ mode = "real" /\ high >= 0 /\ t > high
        raw == IF correction THEN origin + 1 ELSE pos + elapsed * (IF mode = "slow" THEN 1 ELSE 2)
        next == IF raw < 0 THEN 0 ELSE raw
        stop == mode # "loop" /\ next >= End
    IN /\ playing /\ origin < End
       /\ high' = IF stop THEN -1 ELSE h
       /\ pos' = IF stop THEN End ELSE IF mode = "loop" THEN next % End ELSE next
       /\ playing' = ~stop
       /\ origin' = IF stop THEN End ELSE origin
       /\ mode' = mode
       /\ ok' = /\ (t <= high => pos' = pos)
                 /\ (pos' < pos => correction \/ (mode = "loop" /\ next >= End))
                 /\ (correction => pos' = origin + 1)
                 /\ (stop => pos' = End /\ ~playing')

Control(at, run) ==
    /\ high' = -1 /\ origin' = at /\ pos' = at /\ playing' = run
    /\ UNCHANGED <<mode, ok>>
Next == \/ \E t \in 0..5, card \in BOOLEAN : Draw(t,card)
        \/ Control(pos,FALSE)
        \/ Control(IF origin = End THEN 0 ELSE origin,TRUE)
        \/ \E at \in {0,2,4}: Control(at,playing)
Safe == ok /\ pos \in 0..End /\ (~playing => high = -1)
=============================================================================
