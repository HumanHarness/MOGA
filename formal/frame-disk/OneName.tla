---------------------------- MODULE OneName ----------------------------
EXTENDS Naturals, FiniteSets
\* A project opened with some of its frame files damaged (#2897). A play and the filling at rest look for a frame's file
\* by its place. A frame not found is drawn: playing, perhaps before its <Html> page's picture came. One drawn whole is
\* kept in memory and its file is written, once it is known that the disk lacks it.
\*   Same    a frame drawn paused is written under its place too, not under its content
\*   Strict  a frame drawn without its page is not kept
\*   Fills   the preview at rest draws the frames neither memory nor the disk has
CONSTANTS Film, Opens, Same, Strict, Fills
VARIABLES place, content, memory, wrong, at, playing, opens
vars == <<place, content, memory, wrong, at, playing, opens>>
Frames == 1..Film

\* place[f]: whether the file a play looks for is whole. content: the frames written under their content.
Init == /\ place \in [Frames -> BOOLEAN] /\ content = {} /\ memory = {} /\ wrong = {}
        /\ at \in Frames /\ playing = FALSE /\ opens = Opens

\* Frame f drawn, whole or not, its file written under its place or its content.
Keep(f, whole, byPlace) ==
  IF whole \/ ~Strict
  THEN /\ memory' = memory \cup {f}
       /\ wrong' = IF whole THEN wrong ELSE wrong \cup {f}
       /\ place' = IF byPlace THEN [place EXCEPT ![f] = TRUE] ELSE place
       /\ content' = IF byPlace THEN content ELSE content \cup {f}
  ELSE UNCHANGED <<memory, wrong, place, content>>

\* The frame due while it plays: read, or drawn with its page or before it.
Play == /\ playing /\ at \notin memory
        /\ IF place[at] THEN memory' = memory \cup {at} /\ UNCHANGED <<place, content, wrong>>
           ELSE \E whole \in BOOLEAN : Keep(at, whole, TRUE)
        /\ UNCHANGED <<at, playing, opens>>
Step == playing /\ at < Film /\ at' = at + 1 /\ UNCHANGED <<place, content, memory, wrong, playing, opens>>
Start == ~playing /\ opens > 0 /\ playing' = TRUE /\ UNCHANGED <<place, content, memory, wrong, at, opens>>
Stop == playing /\ playing' = FALSE /\ UNCHANGED <<place, content, memory, wrong, at, opens>>
Seek == /\ ~playing /\ opens > 0 /\ at' \in Frames
        /\ UNCHANGED <<place, content, memory, wrong, playing, opens>>

\* Paused, the frame on screen is drawn again until its page is there; the disk is not asked before it.
Paused == /\ ~playing /\ at \notin memory /\ Keep(at, TRUE, Same)
          /\ UNCHANGED <<at, playing, opens>>
\* At rest, once the frame on screen is kept.
Fill == /\ Fills /\ ~playing /\ at \in memory
        /\ \E f \in Frames : f \notin memory /\ ~place[f] /\ Keep(f, TRUE, TRUE)
        /\ UNCHANGED <<at, playing, opens>>
\* Closed, any files damaged, and opened again; at last it is left alone.
Reopen == /\ opens > 0 /\ opens' = opens - 1 /\ memory' = {} /\ wrong' = {} /\ playing' = FALSE
          /\ place' \in {p \in [Frames -> BOOLEAN] : \A f \in Frames : p[f] => place[f]}
          /\ UNCHANGED <<content, at>>

Next == Play \/ Step \/ Start \/ Stop \/ Seek \/ Paused \/ Fill \/ Reopen
Spec == Init /\ [][Next]_vars /\ WF_vars(Reopen) /\ WF_vars(Stop) /\ WF_vars(Paused) /\ WF_vars(Fill)

\* No frame is kept that lacks its page.
OnlyWhole == wrong = {}
\* No file is written that nothing looks for.
AllRead == Same => content = {}
\* Left alone, the preview has every file whole again.
Repaired == <>[](\A f \in Frames : place[f])
========================================================================
