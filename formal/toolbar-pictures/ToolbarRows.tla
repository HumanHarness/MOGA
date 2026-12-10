---- MODULE ToolbarRows ----
EXTENDS FiniteSets
CONSTANT KeepById
Cards == {"tile", "other", "third"}
VARIABLES visible, selected, mounted
vars == <<visible, selected, mounted>>

(* One physical toolbar row. A picture should keep its instance when an
   element in the row is picked or the stage offers another one. *)
Init == /\ visible = {"tile", "other"} /\ selected = {"tile"}
        /\ mounted = [c \in Cards |-> FALSE]

(* Labels are one bit per card. Toggle on each remount so an action can
   compare the identities immediately before and after an update. *)
Update(v, s) ==
    /\ visible' = v /\ selected' = s
    /\ mounted' = [c \in Cards |-> IF c \in v /\ (~KeepById \/ c \notin visible)
                               THEN ~mounted[c] ELSE mounted[c]]

Pick(c) == /\ c \in visible \ selected /\ Update(visible, selected \cup {c})
Offer(v) == /\ v \in SUBSET Cards /\ selected \subseteq v /\ v # visible
            /\ Update(v, selected)
Next == (\E c \in Cards : Pick(c)) \/ (\E v \in SUBSET Cards : Offer(v))
Spec == Init /\ [][Next]_vars
KeepsCard == [][\A c \in visible \cap visible' : mounted[c] = mounted'[c]]_vars
====
