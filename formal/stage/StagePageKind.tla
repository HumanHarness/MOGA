--------------------------- MODULE StagePageKind ---------------------------
(***************************************************************************)
(* Which page the web preview's web view holds: the DOM stage (stage.html) *)
(* or the engine's (engine-stage.html, a TSX tab). The preview asks for    *)
(* the page of the kind it shows (stagePage) each time that kind changes;  *)
(* each ask is a fetch of its HTML, answered in any order. A page says     *)
(* hello once it runs; a hello from a page of another kind is the page    *)
(* being left and is ignored. The watchdog's restart (retry) sets the same *)
(* HTML again, so it cannot mend a page of the wrong kind.                 *)
(*                                                                         *)
(* The promise: in the end the web view holds the page of the kind shown, *)
(* and it said hello (EventuallyShown).                                    *)
(*                                                                         *)
(* Guard = TRUE: an answer for a kind no longer shown is dropped (the code,*)
(* preview-stage.ts `set`). FALSE: the DOM stage's HTML landing after the  *)
(* engine page's puts it back, and the preview waits for good.             *)
(*                                                                         *)
(* Code: studio/features/preview-stage.ts (the stageHtml effect, onMessage *)
(* hello), studio/features/stage-page.ts (stagePage).                      *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Guard, Switches

Kinds == {"dom", "engine"}

VARIABLES
    want,      \* stagePage(): the kind shown
    asked,     \* kinds whose HTML is fetched and not answered yet
    html,      \* stageHtml: the kind of the HTML the web view holds ("none" before any)
    hello,     \* st().helloAt # 0: a hello of the kind shown was heard
    left       \* switches still to come

vars == <<want, asked, html, hello, left>>

Init == want = "dom" /\ asked = {"dom"} /\ html = "none" /\ hello = FALSE /\ left = Switches

(* the kind shown changes (a TSX tab comes to the front, or goes): the effect fetches that kind's HTML, and no page
   counts as listening until one of the new kind says hello *)
Switch ==
    /\ left > 0
    /\ \E k \in Kinds \ {want} : want' = k /\ asked' = asked \cup {k}
    /\ hello' = FALSE /\ left' = left - 1
    /\ UNCHANGED html

(* a fetch answers: its HTML becomes the web view's, unless (Guard) its kind is no longer shown *)
Answer(k) ==
    /\ k \in asked
    /\ asked' = asked \ {k}
    /\ html' = IF Guard /\ k # want THEN html ELSE k
    /\ hello' = IF html' # html THEN FALSE ELSE hello
    /\ UNCHANGED <<want, left>>

(* the page held runs and says hello; one of another kind is ignored *)
Hello ==
    /\ html = want /\ ~hello
    /\ hello' = TRUE
    /\ UNCHANGED <<want, asked, html, left>>

Next == Switch \/ (\E k \in Kinds : Answer(k)) \/ Hello

Spec == Init /\ [][Next]_vars /\ \A k \in Kinds : WF_vars(Answer(k)) /\ WF_vars(Hello)

TypeOK == want \in Kinds /\ asked \subseteq Kinds /\ html \in Kinds \cup {"none"} /\ hello \in BOOLEAN

EventuallyShown == <>[](html = want /\ hello)
=============================================================================
