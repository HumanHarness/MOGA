------------------------------- MODULE Batch -------------------------------
(***************************************************************************)
(* A run of component elements drawn into one canvas while the preview     *)
(* plays (runtime/batch.ts, runtime/runtime.ts paintLayers / paintRun).    *)
(*                                                                         *)
(* The promise (Shown): after every frame, each element on screen is       *)
(* shown exactly once, as it is now (its value, in the theme shown):       *)
(* either by its node or by the canvas, never by both, never stale; an     *)
(* element that is off is shown by neither.                                *)
(*                                                                         *)
(* Between frames anything may change: an element's value (a keyframe, a  *)
(* tune), whether it is on, whether the canvas can draw it (a blur, an     *)
(* icon), the theme, play and pause, and which elements the host follows.  *)
(* A frame then paints as the code does: playing and every element         *)
(* paintable and none followed, the canvas, drawn again only when its key  *)
(* changed; otherwise every element its node and the canvas hidden.        *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    Els,        \* the run's elements
    Vals,       \* the values an element may show
    KeyTheme,   \* TRUE: the key holds the theme (the code); FALSE: a theme change leaves the canvas as it was
    KeyOn,      \* TRUE: the key names the elements on (the code); FALSE: only the values of all of them
    HideOnStop  \* TRUE: a frame that is not batched hides the canvas (hideRun, the code); FALSE: it stays

VARIABLES
    val, on, ok, theme, playing, followed,   \* the world, as the frame finds it
    phase,                                   \* "change" | "paint"
    shown,                                   \* the canvas is displayed
    drawn,                                   \* what the canvas holds: element -> <<value, theme>>, or <<>> when not drawn there
    key,                                     \* the key it was drawn with (<<>>: never, or hidden)
    node                                     \* element -> what its node shows: <<value, theme>>, or <<>> when out of the page

vars == <<val, on, ok, theme, playing, followed, phase, shown, drawn, key, node>>
None == <<>>
Themes == {"light", "dark"}

TypeOK ==
    /\ val \in [Els -> Vals] /\ on \in [Els -> BOOLEAN] /\ ok \in [Els -> BOOLEAN]
    /\ theme \in Themes /\ playing \in BOOLEAN /\ followed \subseteq Els
    /\ phase \in {"change", "paint"} /\ shown \in BOOLEAN

Init ==
    /\ val \in [Els -> Vals] /\ on \in [Els -> BOOLEAN] /\ ok \in [Els -> BOOLEAN]
    /\ theme \in Themes /\ playing = FALSE /\ followed = {}
    /\ phase = "paint" /\ shown = FALSE
    /\ drawn = [e \in Els |-> None] /\ key = None /\ node = [e \in Els |-> None]

\* the world changes between two frames: one thing at a time
Change ==
    /\ phase = "change"
    /\ \/ \E e \in Els, v \in Vals : val' = [val EXCEPT ![e] = v] /\ UNCHANGED <<on, ok, theme, playing, followed>>
       \/ \E e \in Els : on' = [on EXCEPT ![e] = ~@] /\ UNCHANGED <<val, ok, theme, playing, followed>>
       \/ \E e \in Els : ok' = [ok EXCEPT ![e] = ~@] /\ UNCHANGED <<val, on, theme, playing, followed>>
       \/ \E t \in Themes : theme' = t /\ UNCHANGED <<val, on, ok, playing, followed>>
       \/ playing' = ~playing /\ UNCHANGED <<val, on, ok, theme, followed>>
       \/ \E f \in SUBSET Els : followed' = f /\ UNCHANGED <<val, on, ok, theme, playing>>
       \/ UNCHANGED <<val, on, ok, theme, playing, followed>>   \* the same frame drawn again
    /\ phase' = "paint"
    /\ UNCHANGED <<shown, drawn, key, node>>

Live == {e \in Els : on[e]}
Now(e) == <<val[e], theme>>
\* the key: what each element on shows, the theme; or, cut down, what a config leaves out
KeyNow ==
    LET vs == IF KeyOn THEN [e \in Live |-> val[e]] ELSE [e \in Els |-> val[e]]
    IN IF KeyTheme THEN <<vs, theme>> ELSE <<vs>>

Batched == playing /\ followed = {} /\ \A e \in Live : ok[e]

Paint ==
    /\ phase = "paint"
    /\ IF Batched
       THEN /\ node' = [e \in Els |-> None]                         \* every node parked (an element off is out anyway)
            /\ IF key = KeyNow /\ shown
               THEN UNCHANGED <<drawn, key, shown>>                  \* clean: the canvas is left as it is
               ELSE /\ drawn' = [e \in Els |-> IF on[e] THEN Now(e) ELSE None]
                    /\ key' = KeyNow
                    /\ shown' = TRUE
       ELSE /\ node' = [e \in Els |-> IF on[e] THEN Now(e) ELSE None]
            /\ IF HideOnStop
               THEN shown' = FALSE /\ key' = None /\ UNCHANGED drawn
               ELSE UNCHANGED <<shown, key, drawn>>
    /\ phase' = "change"
    /\ UNCHANGED <<val, on, ok, theme, playing, followed>>

Next == Change \/ Paint
Spec == Init /\ [][Next]_vars

InCanvas(e) == shown /\ drawn[e] # None
\* after a frame is painted, each element is shown once and as it is now; one off is shown by nothing
Shown ==
    phase = "change" =>
        \A e \in Els :
            IF on[e]
            THEN \/ node[e] = Now(e) /\ ~InCanvas(e)
                 \/ node[e] = None /\ InCanvas(e) /\ drawn[e] = Now(e)
            ELSE node[e] = None /\ ~InCanvas(e)
=============================================================================
