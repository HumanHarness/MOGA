---------------------------- MODULE FramePlan ----------------------------
EXTENDS Integers, Sequences, Observations
CONSTANT IgnoreRevision, DelayCut
VARIABLES rev, frame, answer
vars == <<rev, frame, answer>>

Revisions == 1..21
Requests == -1..8
Valid(n) == n \in 0..7
Cut(r) == 1 + ((r - 1) \div 3)
FastIn(r) == <<0, 1, 3>>[1 + ((r - 1) % 3)]
Clip(r, n) == IF n < Cut(r) THEN "slow" ELSE "fast"
\* Source clocks from the authored trims in seconds and frame rates 4/16.
Ordinal(r, n) ==
    IF n < Cut(r) THEN LET raw == 1 + (n \div 2) IN IF raw > 3 THEN 3 ELSE raw
    ELSE LET raw == 2 * (FastIn(r) + n - Cut(r))
         IN IF raw > 10 THEN 10 ELSE raw
LayerOrder(r, n) ==
    <<Clip(r, n), "key">> \o (IF n >= 2 THEN <<"glass">> ELSE <<>>)
                          \o (IF n = 0 THEN <<"inactive">> ELSE <<>>)
Read(r, n) == Observed[r][n + 2]

Init == /\ rev = 1 /\ frame = -1 /\ answer = Read(1, -1)
Next == \E r \in Revisions, n \in Requests :
    /\ rev' = r /\ frame' = n
    /\ answer' = IF IgnoreRevision /\ n = frame THEN answer
                 ELSE IF DelayCut /\ n = Cut(r) THEN [Read(r, n) EXCEPT !.src = Read(r, n - 1).src]
                 ELSE Read(r, n)
Spec == Init /\ [][Next]_vars

Address == IF Valid(frame)
           THEN IF ~answer.ok THEN FALSE
                ELSE /\ answer.revision = RevisionsSHA[rev]
                     /\ answer.index = frame /\ answer.fps = 8
           ELSE ~answer.ok
Picture == IF ~Valid(frame) THEN TRUE
           ELSE IF ~answer.ok THEN FALSE
           ELSE LET clip == Clip(rev, frame)
                    ordinal == Ordinal(rev, frame)
                IN /\ answer.layers = LayerOrder(rev, frame)
                   /\ answer.src = IF clip = "slow" THEN "media/slow.mov" ELSE "media/fast.mov"
                   /\ answer.ordinal = ordinal
                   /\ answer.pts = ordinal * (IF clip = "slow" THEN 256 ELSE 1000)
                   /\ answer.base = IF clip = "slow" THEN "1/1024" ELSE "1/16000"
                   /\ answer.x = 24 + 4 * frame
                   /\ answer.opacity16 = 8 + frame
                   /\ answer.codeFrame = IF frame < 2 THEN -1 ELSE IF frame < 4 THEN 0 ELSE frame - 3
                   /\ answer.green = IF frame < 2 THEN -1 ELSE 80 + 16 * (frame - 2)
=============================================================================
