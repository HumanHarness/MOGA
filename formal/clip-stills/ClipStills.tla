---- MODULE ClipStills ----
EXTENDS Naturals
CONSTANT Fault
\* A visible slot, two files, one outstanding decoder. Times in centiseconds.
VARIABLES source, mid, step, request, target, asked, held, stopped, shown
vars == <<source,mid,step,request,target,asked,held,stopped,shown>>
Last(s) == IF s = 1 THEN 13 ELSE 20
PTS(s) == IF s = 1 THEN {0,4,13} ELSE {0,4,17,20}
Frame(s,t) == CHOOSE p \in PTS(s): p <= t /\ (\A k \in PTS(s): k <= t => k <= p)
Init == /\ source = 1 /\ mid = 0 /\ step = 4
        /\ request = 0 /\ target = 0 /\ asked = 0
        /\ held = FALSE /\ stopped = FALSE /\ shown = 0
View == /\ source # 0 /\ source' \in {0,1,2}
        /\ mid' \in {0,4,12,13,17,18,20,25} /\ step' \in {2,4}
        /\ shown' = 0 /\ UNCHANGED <<request,target,asked,held,stopped>>
Start == /\ source # 0 /\ request = 0 /\ request' = source
         /\ target' = mid
         /\ asked' = CASE Fault = "floor" /\ mid >= Last(source) -> (Last(source) \div step) * step
                        [] Fault = "average" /\ source = 2 /\ mid = 18 -> 13
                        [] OTHER -> Frame(source,mid)
         /\ held' = TRUE /\ stopped' = FALSE /\ UNCHANGED <<source,mid,step,shown>>
Cancel == /\ request # 0 /\ stopped' = TRUE
          /\ UNCHANGED <<source,mid,step,request,target,asked,held,shown>>
Finish == /\ request # 0
          /\ shown' = IF ~stopped /\ (request = source \/ Fault = "stale") THEN request ELSE shown
          /\ held' = (stopped /\ Fault = "leak")
          /\ request' = 0 /\ UNCHANGED <<source,mid,step,target,asked,stopped>>
Next == View \/ Start \/ Cancel \/ Finish
Spec == Init /\ [][Next]_vars /\ WF_vars(Finish)
Tail == request # 0 => asked <= Last(request) /\ (target >= Last(request) => asked = Last(request))
Picture == request # 0 => asked \in PTS(request) /\ asked <= target
           /\ (\A p \in PTS(request): p <= target => p <= asked)
CacheTime(t) == IF Fault = "alias" THEN (t * 15) \div 100 ELSE Frame(2,t)
Distinct == request = 2 /\ target = 18 => CacheTime(16) # CacheTime(target)
Visible == shown = 0 \/ shown = source
Released == held = (request # 0)
Drains == held ~> ~held
====
