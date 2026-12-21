------------------------------ MODULE Session ------------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Cancel
\* One process can start twice. The room can accept hello before the
\* answer reaches LiveSync. Old callbacks may still run after detach.
VARIABLES run, link, sockets, current, joined, retry, answers
vars == <<run,link,sockets,current,joined,retry,answers>>
Init == /\ run = 0 /\ link = "off" /\ sockets = {} /\ current = 0
        /\ joined = {} /\ retry = FALSE /\ answers = {}
Start == /\ link = "off" /\ run < 2
         /\ run' = run+1 /\ link' = "opening"
         /\ UNCHANGED <<sockets,current,joined,retry,answers>>
Open == /\ link # "off" /\ (link = "opening" \/ retry)
        /\ current < 4 /\ current' = current+1
        /\ sockets' = sockets \cup {current'} /\ retry' = (retry /\ link = "opening")
        /\ link' = IF link = "idle" THEN "illegal" ELSE "connecting"
        /\ UNCHANGED <<run,joined,answers>>
Join == /\ current \in sockets \ joined /\ joined' = joined \cup {current}
        /\ answers' = answers \cup {current}
        /\ UNCHANGED <<run,link,sockets,current,retry>>
Hear == \E s \in answers :
        /\ answers' = answers \ {s}
        /\ link' = IF s = current /\ s \in sockets THEN "idle" ELSE link
        /\ UNCHANGED <<run,sockets,current,joined,retry>>
Detach == /\ sockets' = sockets \ {current} /\ joined' = joined \ {current}
          /\ UNCHANGED <<run,current,answers>>
Drop == /\ current \in sockets /\ Detach /\ retry' = TRUE /\ link' = "offline"
Stop == /\ Detach /\ link' = "off" /\ retry' = (retry /\ ~Cancel)
Spec == Init /\ [][Start \/ Open \/ Join \/ Hear \/ Drop \/ Stop]_vars
Legal == link # "illegal"
Takeover == link = "off" => joined = {}
Single == Cardinality(sockets) <= 1
=============================================================================
