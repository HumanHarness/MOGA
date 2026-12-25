------------------------------ MODULE Steps ------------------------------
\* Playing, one page: an ask names the next film frames that lack it, and the page server gives them one by one
\* (engine/src/bin/moga-gpu.rs `run_ahead`, studio/ext/moga-native/src/pages.rs `Pages::upcoming`, `read_ahead`).
\* Time goes in ticks. A film frame lasts Per of them, an ask takes Trip to get there, and the page takes `cost` for a
\* frame, the same for a whole run, and Load more for its first. The film may jump once, at any time, forwards or back.
EXTENDS Naturals, Sequences, FiniteSets
CONSTANTS Guard, Per, Trip, Load, Named, Window, Length, Ticks
VARIABLES now, cost, epoch, from, since, phase, left, whole, queue, of, pace, got, passed, drawn, back, stale
vars == <<now, cost, epoch, from, since, phase, left, whole, queue, of, pace, got, passed, drawn, back, stale>>
Film(t) == from + (t - since) \div Per
\* the tick from which film frame f is no longer on screen
Gone(f) == since + (f + 1 - from) * Per
Least(S) == CHOOSE f \in S : \A g \in S : f <= g
RECURSIVE FirstOf(_, _)
FirstOf(S, n) == IF S = {} \/ n = 0 THEN <<>> ELSE <<Least(S)>> \o FirstOf(S \ {Least(S)}, n - 1)
Count == IF Guard = "one" THEN 1 ELSE Named
\* what is asked for at tick t: nothing the page gave, nor what it is past
Lacking(t, had, past) ==
  FirstOf({f \in (Film(t) + 1)..(Film(t) + Window) : f \notin had /\ (f \notin past \/ Guard = "again")}, Count)
\* the frames left of q once those that would come too late are passed over, but for the last
RECURSIVE Pass(_, _, _)
Pass(q, t, took) == IF Guard # "all" /\ Len(q) > 1 /\ Gone(Head(q)) < t + took THEN Pass(Tail(q), t, took) ELSE q
Range(q) == {q[i] : i \in 1..Len(q)}

Init == /\ now = 0 /\ cost \in 1..3 /\ epoch = 1 /\ from = 0 /\ since = 0
        /\ phase = "idle" /\ left = 0 /\ whole = 0 /\ queue = <<>> /\ of = 1 /\ pace = 0
        /\ got = {} /\ passed = {} /\ drawn = 0 /\ back = FALSE /\ stale = 0
Ask == /\ phase = "idle" /\ Lacking(now, got, passed) # <<>>
       /\ queue' = Lacking(now, got, passed) /\ of' = epoch /\ phase' = "trip" /\ left' = Trip
       /\ UNCHANGED <<now, cost, epoch, from, since, whole, pace, got, passed, drawn, back, stale>>
\* the page server goes on to the frames of q at tick t, or is through with them
GoOn(q, t, took) ==
  LET next == IF of = epoch THEN Pass(q, t, took) ELSE q
  IN /\ queue' = next
     /\ passed' = IF of = epoch THEN passed \cup (Range(q) \ Range(next)) ELSE passed
     /\ phase' = IF next = <<>> THEN "idle" ELSE "draw"
     /\ whole' = IF next = <<>> THEN 0 ELSE IF took = 0 THEN cost + Load ELSE cost
     /\ left' = whole'
Tick ==
  /\ now < Ticks /\ (phase # "idle" \/ Lacking(now, got, passed) = <<>>) /\ now' = now + 1
  /\ CASE phase = "idle" -> UNCHANGED <<phase, left, whole, queue, pace, got, passed, drawn, back, stale>>
       [] phase # "idle" /\ left > 1 ->
            /\ left' = left - 1 /\ UNCHANGED <<phase, whole, queue, pace, got, passed, drawn, back, stale>>
       [] phase = "trip" /\ left <= 1 -> GoOn(queue, now + 1, pace) /\ UNCHANGED <<pace, got, drawn, back, stale>>
       [] phase = "draw" /\ left <= 1 ->
            /\ pace' = whole
            /\ got' = IF of = epoch \/ Guard = "late" THEN got \cup {Head(queue)} ELSE got
            /\ drawn' = IF of = epoch THEN Head(queue) ELSE drawn
            /\ back' = (back \/ (of = epoch /\ Head(queue) <= drawn))
            /\ stale' = IF of = epoch THEN stale ELSE stale + 1
            \* told that nobody waits, it goes no further
            /\ IF of # epoch /\ Guard # "deaf"
               THEN phase' = "idle" /\ left' = 0 /\ queue' = <<>> /\ UNCHANGED <<whole, passed>>
               ELSE GoOn(Tail(queue), now + 1, whole)
  /\ UNCHANGED <<cost, epoch, from, since, of>>
Jump == /\ epoch = 1 /\ now > 0 /\ now < Ticks /\ epoch' = 2 /\ from' \in {0, Film(now) + Length} /\ since' = now
        /\ got' = {} /\ passed' = {} /\ drawn' = 0
        /\ UNCHANGED <<now, cost, phase, left, whole, queue, of, pace, back, stale>>
Next == Ask \/ Tick \/ Jump \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask \/ Tick)

\* long enough since the start or the last jump for three asks: each gains what its trip cost once
Settled == now - since > Load + 3 * (Trip + Named * cost)
\* a page quicker than the film is there at every frame, whatever an ask's trip takes
OnTime == Settled /\ cost < Per => Film(now) \in got
\* a slower one is a few frames behind at most, and moves on
Moves == Settled => \E f \in got : f <= Film(now) /\ f + 3 >= Film(now)
\* a page is never sent back to a frame before one it drew, which would load it again
Forward == ~back
\* what counts as come was asked for since the last jump
Exact == \A f \in got : f > from /\ f <= Film(now) + Window
\* after a jump, one frame at most is drawn for nobody
Stops == stale <= 1
Ends == <>(now = Ticks)
==========================================================================
