--------------------------- MODULE Sequence ---------------------------
EXTENDS Naturals
CONSTANT Guard
VARIABLES epoch, pending, active, stored, open, count
vars == <<epoch, pending, active, stored, open, count>>
Init == /\ epoch = 1 /\ pending = 0 /\ active = FALSE
        /\ stored = {} /\ open = TRUE /\ count = 0
Ask == /\ open /\ pending = 0 /\ count < 2
       /\ pending' = epoch /\ UNCHANGED <<epoch, active, stored, open, count>>
Interrupt == /\ open /\ epoch < 3 /\ epoch' = epoch + 1
             /\ active' \in BOOLEAN /\ stored' = {} /\ count' = 0
             /\ UNCHANGED <<pending, open>>
Resume == /\ active /\ active' = FALSE
          /\ UNCHANGED <<epoch, pending, stored, open, count>>
Reply == /\ pending # 0
         /\ \E good \in SUBSET {1,2}, media \in BOOLEAN :
            LET exact == good = {1,2} /\ media
                admit == open /\ ~active /\ (pending = epoch \/ Guard = "late")
                         /\ (exact \/ Guard = "partial")
            IN /\ stored' = IF admit THEN {<<pending, exact>>} ELSE stored
               /\ count' = IF admit /\ count < 2 THEN count+1 ELSE count
         /\ pending' = 0 /\ UNCHANGED <<epoch, active, open>>
Close == /\ open /\ open' = FALSE /\ pending' = 0 /\ stored' = {}
         /\ UNCHANGED <<epoch, active, count>>
Next == Ask \/ Interrupt \/ Resume \/ Reply \/ Close \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Ask) /\ WF_vars(Reply) /\ WF_vars(Resume)
Exact == stored \subseteq {<<epoch, TRUE>>}
Released == open \/ (stored = {} /\ pending = 0)
=============================================================================
