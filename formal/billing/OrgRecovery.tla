------------------------ MODULE OrgRecovery ------------------------
EXTENDS Naturals
\* One external_id. A takeover uses a different id; no action matches a name.
VARIABLES phase, remote, profile, journal, misses, healthy
vars == <<phase, remote, profile, journal, misses, healthy>>
Init == /\ phase = "saved" /\ remote = "absent" /\ profile = "none"
        /\ journal = TRUE /\ misses = 0 /\ healthy = FALSE

Post == /\ phase = "saved" /\ phase' \in {"lost", "writing"}
        /\ remote' = "present" /\ UNCHANGED <<profile, journal, misses, healthy>>
Stop == /\ phase \in {"saved", "writing"} /\ phase' = "lost"
        /\ UNCHANGED <<remote, profile, journal, misses, healthy>>
Commit == /\ phase = "writing" /\ profile = "none"
          /\ profile' = "pending" /\ phase' = "done"
          /\ UNCHANGED <<remote, journal, misses, healthy>>
Pay == /\ profile = "pending" /\ profile' = "paid"
       /\ UNCHANGED <<phase, remote, journal, misses, healthy>>
\* A transient 404 cannot outlast retention. A saved POST starts before retention ends.
Miss == /\ journal /\ (remote = "absent" \/ ~healthy)
        /\ misses < 2 /\ (misses = 0 \/ (remote = "absent" /\ phase # "saved"))
        /\ misses' = misses + 1 /\ journal' = (misses = 0)
        /\ UNCHANGED <<phase, remote, profile, healthy>>
Lookup == /\ journal /\ remote = "present" /\ misses' = 0
          /\ journal' = (profile \in {"none", "blocked"})
          /\ profile' = IF journal' THEN "blocked" ELSE profile
          /\ UNCHANGED <<phase, remote, healthy>>
Delete == /\ profile = "blocked" /\ remote = "present"
          /\ remote' = "absent" /\ UNCHANGED <<phase, profile, journal, misses, healthy>>
Recover == /\ ~healthy /\ healthy' = TRUE /\ UNCHANGED <<phase, remote, profile, journal, misses>>
Next == Post \/ Stop \/ Commit \/ Pay \/ Miss \/ Lookup \/ Delete \/ Recover
Spec == Init /\ [][Next]_vars /\ WF_vars(Stop) /\ WF_vars(Recover)
             /\ WF_vars(Lookup) /\ WF_vars(Delete) /\ WF_vars(Miss)
Safe == /\ (profile \in {"pending", "paid"} => remote = "present")
        /\ (remote = "present" /\ ~journal => profile \in {"pending", "paid"})
Drains == <>~journal
====================================================================
