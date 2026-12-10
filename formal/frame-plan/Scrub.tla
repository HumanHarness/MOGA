------------------------------ MODULE Scrub ------------------------------
EXTENDS Naturals

\* Abstract the single CodeFrame seek worker and its latest requested picture.
\* A target includes the document AND the frame (frames 2 and 3 of the fixture
\* share a Code clock but have different parameters). The worker may coalesce
\* intermediate requests. An individual reply can arrive after many seeks.
CONSTANTS LoseWake, AcceptRetired
VARIABLES want, shown, flight, retired, phase, stopped, badWrite
vars == <<want, shown, flight, retired, phase, stopped, badWrite>>
Targets == {1,2} \X (2..5)
Empty == <<0,0>>

Init == /\ want = <<1,2>> /\ shown = want /\ flight = Empty
        /\ phase = "idle" /\ retired = FALSE /\ badWrite = FALSE /\ stopped = FALSE

Seek(to) ==
    /\ ~stopped
    /\ LET reload == to[1] # want[1] IN
       /\ want' = to
       /\ shown' = IF reload THEN Empty ELSE shown
       \* A -> B -> A still retires the first A worker's reply.
       /\ retired' = (retired \/ (reload /\ phase = "pending"))
    /\ phase' = IF phase = "idle" THEN "drive" ELSE phase
    /\ UNCHANGED <<flight, stopped, badWrite>>

Drive ==
    /\ phase = "drive"
    /\ IF want = shown
       THEN /\ phase' = "handoff" /\ flight' = Empty
       ELSE /\ phase' = "pending" /\ flight' = want
    /\ UNCHANGED <<want, shown, retired, stopped, badWrite>>

Reply ==
    /\ phase = "pending"
    /\ LET publish == ~retired \/ AcceptRetired IN
       /\ shown' = IF publish THEN flight ELSE shown
       /\ badWrite' = (badWrite \/ (publish /\ retired))
    /\ phase' = "drive" /\ flight' = Empty /\ retired' = FALSE
    /\ UNCHANGED <<want, stopped>>

\* The final comparison and relinquishing ownership must not strand a newer
\* want. The old implementation cleared running in a later finally microtask.
Handoff ==
    /\ phase = "handoff"
    /\ phase' = IF LoseWake \/ shown = want THEN "idle" ELSE "drive"
    /\ UNCHANGED <<want, shown, flight, retired, stopped, badWrite>>

Stop == /\ ~stopped /\ stopped' = TRUE
        /\ UNCHANGED <<want, shown, flight, retired, phase, badWrite>>
Work == Drive \/ Reply \/ Handoff
Next == (\E to \in Targets : Seek(to)) \/ Stop \/ Work
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)
NoRetiredPicture == ~badWrite
NoLostSeek == phase = "idle" => shown = want
\* If the user stops and pending work can complete, the final picture settles.
Settles == stopped ~> (phase = "idle" /\ shown = want)
=============================================================================
