---- MODULE HomeProjects ----
EXTENDS Naturals, FiniteSets
CONSTANTS SharedOwner, KeyedCards

(* Home and its project menu both refresh the same visible list. A fetched
   snapshot contains the revision at request time. Renaming B changes its
   label, while removing A changes membership. Both keep B's cover URL. *)
Projects(rev) == IF rev < 2 THEN {"A", "B"} ELSE {"B"}
Sources == {"launcher", "menu"}
VARIABLES revision, issued, latest, shown, pending, displayed, mounted
vars == <<revision, issued, latest, shown, pending, displayed, mounted>>
Init == /\ revision = 0 /\ issued = 0 /\ latest = [s \in Sources |-> 0] /\ shown = 0 /\ pending = {}
        /\ displayed = 0 /\ mounted = Projects(0)

Edit == /\ revision < 2 /\ revision' = revision + 1
        /\ UNCHANGED <<issued, latest, shown, pending, displayed, mounted>>

Request(source) ==
    /\ issued < 3
    /\ issued' = issued + 1
    /\ latest' = [latest EXCEPT ![source] = issued']
    /\ pending' = pending \cup {[id |-> issued', rev |-> revision, source |-> source]}
    /\ UNCHANGED <<revision, shown, displayed, mounted>>

(* With separate counters each caller accepts its own latest result. A result
   may already be obsolete even though its caller has made no further request. *)
Finish(r, ok) ==
    LET accepted == ok /\ (IF SharedOwner THEN r.id > shown
                           ELSE r.id = latest[r.source])
    IN /\ shown' = IF accepted THEN r.id ELSE shown
       /\ pending' = pending \ {r}
       /\ displayed' = IF accepted THEN r.rev ELSE displayed
       /\ mounted' = IF accepted THEN (IF KeyedCards THEN mounted \cap Projects(r.rev) ELSE {}) ELSE mounted
       /\ UNCHANGED <<revision, issued, latest>>

Paint(p) == /\ p \in Projects(displayed) \ mounted
            /\ mounted' = mounted \cup {p}
            /\ UNCHANGED <<revision, issued, latest, shown, pending, displayed>>

Next == \/ Edit
        \/ \E source \in Sources : Request(source)
        \/ \E r \in pending, ok \in BOOLEAN : Finish(r, ok)
        \/ \E p \in {"A", "B"} : Paint(p)

Spec == Init /\ [][Next]_vars
KeepsNewerList == [][displayed' >= displayed]_vars
KeepsMountedCovers == [][mounted \cap Projects(displayed') \subseteq mounted']_vars
====
