---- MODULE LibraryCovers ----
EXTENDS FiniteSets
CONSTANTS Broadcast, RebuildReadyList

(* Two cards per view. The first two views show the same project in different
   themes; the third opens another project with the same item names. A request
   retains its original key after the user leaves that view. *)
Views == {"A/light", "A/dark", "B/light"}
Items == {"title", "quote"}
Keys == Views \X Items
Visible(v) == {v} \X Items
VARIABLES view, pending, ready, failed, painted
vars == <<view, pending, ready, failed, painted>>

Init == /\ view = "A/light"
        /\ pending = {} /\ ready = {} /\ failed = {} /\ painted = {}

Request(k) == /\ k \in Visible(view) \ (pending \cup ready \cup failed)
              /\ pending' = pending \cup {k}
              /\ UNCHANGED <<view, ready, failed, painted>>

(* Publishing a result used to replace every subscribed picture. A new Image
   has no visible pixels until it loads and fades in, modeled by Paint. *)
Finish(k, ok) == /\ k \in pending
                 /\ pending' = pending \ {k}
                 /\ ready' = IF ok THEN ready \cup {k} ELSE ready
                 /\ failed' = IF ok THEN failed ELSE failed \cup {k}
                 /\ painted' = IF Broadcast \/ (RebuildReadyList /\ ok /\ k \in Visible(view))
                                THEN {} ELSE painted \ {k}
                 /\ UNCHANGED view

Paint(k) == /\ k \in (Visible(view) \cap ready) \ painted
            /\ painted' = painted \cup {k}
            /\ UNCHANGED <<view, pending, ready, failed>>

Switch(v) == /\ v # view /\ view' = v /\ painted' = {}
             /\ UNCHANGED <<pending, ready, failed>>

Next == \/ \E k \in Keys : Request(k) \/ Paint(k) \/ (\E ok \in BOOLEAN : Finish(k, ok))
        \/ \E v \in Views : Switch(v)
Spec == Init /\ [][Next]_vars

OnlyVisibleResults == painted \subseteq (ready \cap Visible(view))
KeepsPaint == [][view = view' => painted \subseteq painted']_vars
====
