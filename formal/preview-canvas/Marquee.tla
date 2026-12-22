---------------------------- MODULE Marquee ----------------------------
(* Two drags on a paused stage. The once-per-drag drawn reply paints a
   hint only. The release hit decides the pick, and follow supplies the
   geometry that a subsequent move, stretch or turn needs. Replies may
   arrive after release, cancellation or the next press. *)
EXTENDS Naturals

CONSTANTS ReadOnce, CheckOwner, KeepFrame
VARIABLES press, held, reads, waiting, hint, hits, selected, followed, editable
vars == <<press, held, reads, waiting, hint, hits, selected, followed, editable>>

Init ==
  /\ press = 0 /\ held = FALSE /\ reads = 0 /\ waiting = {} /\ hint = 0
  /\ hits = {} /\ selected = 0 /\ followed = 0 /\ editable = 0

Press ==
  /\ ~held /\ press < 2
  /\ press' = press + 1 /\ held' = TRUE /\ reads' = 0
  /\ UNCHANGED <<waiting, hint, hits, selected, followed, editable>>

Move ==
  /\ held /\ reads < 2
  /\ IF ReadOnce /\ reads > 0
        THEN UNCHANGED <<reads, waiting>>
        ELSE /\ reads' = reads + 1 /\ waiting' = waiting \cup {press}
  /\ UNCHANGED <<press, held, hint, hits, selected, followed, editable>>

Snapshot(n) ==
  /\ n \in waiting /\ waiting' = waiting \ {n}
  /\ hint' = IF ~CheckOwner \/ (held /\ press = n) THEN n ELSE hint
  /\ UNCHANGED <<press, held, reads, hits, selected, followed, editable>>

End(cancel) ==
  /\ held /\ held' = FALSE /\ hint' = 0
  /\ hits' = IF cancel \/ reads = 0 THEN hits ELSE hits \cup {press}
  /\ UNCHANGED <<press, reads, waiting, selected, followed, editable>>

Hit(n) ==
  /\ n \in hits /\ hits' = hits \ {n}
  /\ selected' = IF n = press THEN n ELSE selected
  /\ UNCHANGED <<press, held, reads, waiting, hint, followed, editable>>

Follow ==
  /\ selected # 0 /\ followed' = selected
  /\ editable' = IF KeepFrame THEN selected ELSE 0
  /\ UNCHANGED <<press, held, reads, waiting, hint, hits, selected>>

Next == Press \/ Move \/ Follow \/ (\E n \in 1..2 : Snapshot(n) \/ Hit(n)) \/ (\E cancel \in BOOLEAN : End(cancel))
Spec == Init /\ [][Next]_vars
OneReadPerDrag == reads <= 1
HintBelongsToPress == hint = 0 \/ (held /\ hint = press)
HandlesAfterFollow == followed = 0 \/ followed # selected \/ editable = selected
=========================================================================
