---------------------------- MODULE StageHello ----------------------------
(***************************************************************************)
(* The Studio's preview and its stage page, with the background queue      *)
(* (library covers) beside it.                                             *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The preview always ends up showing what it is asked to show, as     *)
(*     long as a stage page does not stall for good every time it is       *)
(*     started (EventuallyReady).                                          *)
(*  2. No cover starts while the preview is loading (CoverWaits).          *)
(*  3. Every cover asked for is drawn in the end (CoversDrawn).            *)
(*                                                                         *)
(* A stage page says hello only once its frame has loaded: NSH's web view  *)
(* hands it the message port on the frame's load event. One request that   *)
(* stalls keeps the page silent, and only a restart of the page helps. A   *)
(* page can also stop after its hello (its process ended, a load that      *)
(* never finishes).                                                        *)
(*                                                                         *)
(* Code: studio/features/preview-stage.ts (stageHtml fetch, attachStage,   *)
(* detachStage, the watchdog, retry, onMessage hello/loaded, load) and     *)
(* studio/background.ts (later, work, look, holdWhile).                    *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Watch,       \* TRUE: the watchdog (the code): every second, a page that owes an answer and has been silent too long is
                 \* started again, whatever it owes; FALSE: the hello timer before it (Cap, ArmOnMount below)
    Native,      \* TRUE: the stage is no page but drawn in the Studio's own process (nativeStageShown): never started
                 \* again (#2770). It has nothing to fetch and no process of its own, so its configs have no Stalls
    Release,     \* TRUE: a web view that goes clears st().web (stage-view.tsx StageView, releaseStage)
    ResetAtHello,\* TRUE: the restart count goes back to 0 at a hello; FALSE: only once the page draws (Answer)
    Cap,         \* TRUE: a silent page is started again at most twice (the code before #574)
    ArmOnMount,  \* TRUE: a new stage page (attachStage) arms the hello timer too, not only the stageHtml fetch
    Hold,        \* TRUE: the queue waits while the preview loads (background.ts holdWhile, #574)
    Grow,        \* TRUE: the wait before a restart keeps growing (helloWait has a high ceiling), so in the end it is longer
                 \* than any page that does load takes; FALSE: it stops at 30 s, and a page slower than that is cut every time
    Stalls,      \* how many stage pages may stall or stop for good, in a whole run
    Mounts,      \* how many times the preview's web view may go and come back (a text, a picture or a compare shown)
    Edits,       \* how many times the document may change (revision): a new load
    KeepFrame,   \* TRUE: an edit loads again over the frame drawn (reload(): ready stays, refreshing); FALSE: it covers
                 \* the frame again (ready.set(false), the code before it)
    Covers       \* covers asked for

VARIABLES
    html,      \* stageHtml fetched (non-empty)
    view,      \* the preview's web view is in the page
    mounted,   \* st().web is set: what the watchdog and the covers' hold take for "the preview has a page"
    page,      \* its page: "none" | "loading" | "stalled" | "running" | "dead"
    timer,     \* a hello timer is armed (the setTimeout in the hello effect)
    restarts,  \* st().restarts, as far as it matters: the wait grows for 2 restarts, then stays (helloWait), so 3 stands for more
    hello,     \* st().helloAt # 0
    ready,     \* ready(): the stage has drawn what is shown, at least as it was before the newest load
    pending,   \* a load was asked for and not answered (with ready: refreshing())
    stalls, mounts, edits, \* what is left of each bound
    covers,    \* covers still to draw
    chore,     \* "idle" | "running": the background queue's piece
    bad        \* a cover was started while the preview was loading

vars == <<html, view, mounted, page, timer, restarts, hello, ready, pending, stalls, mounts, edits, covers, chore, bad>>

(* The preview is loading: it has its page's HTML and a web view, and what it shows is not drawn yet, or is drawn again
   (holdWhile: !ready() || refreshing()). *)
Loading == mounted /\ html /\ (~ready \/ pending)

Init ==
    /\ html = FALSE /\ view = FALSE /\ mounted = FALSE /\ page = "none" /\ timer = FALSE
    /\ restarts = 0 /\ hello = FALSE /\ ready = FALSE /\ pending = TRUE
    /\ stalls = Stalls /\ mounts = Mounts /\ edits = Edits
    /\ covers = Covers /\ chore = "idle" /\ bad = FALSE

(* preview-stage.ts: fetch(`${base}/runtime/engine-stage.html`) then stageHtml.set(html); the hello effect arms its timer. *)
Fetch ==
    /\ ~html
    /\ html' = TRUE
    /\ timer' = TRUE
    /\ page' = IF view THEN "loading" ELSE page
    /\ UNCHANGED <<view, mounted, restarts, hello, ready, pending, stalls, mounts, edits, covers, chore, bad>>

(* attachStage: a new web view, a new page with nothing drawn. *)
Mount ==
    /\ ~view /\ mounts > 0
    /\ view' = TRUE /\ mounted' = TRUE
    /\ mounts' = mounts - 1
    /\ page' = IF html THEN "loading" ELSE "none"
    /\ hello' = FALSE /\ ready' = FALSE /\ pending' = TRUE
    /\ timer' = IF ArmOnMount /\ html THEN TRUE ELSE timer
    /\ UNCHANGED <<html, restarts, stalls, edits, covers, chore, bad>>

(* The preview showing a text, a picture or a compare: the web view goes. Released, st().web is cleared with helloAt
   and ready; otherwise (attachStage(null) returned at once) they stay as they were. *)
Unmount ==
    /\ view
    /\ view' = FALSE /\ page' = "none"
    /\ IF Release THEN mounted' = FALSE /\ hello' = FALSE /\ ready' = FALSE ELSE UNCHANGED <<mounted, hello, ready>>
    /\ UNCHANGED <<html, timer, restarts, pending, stalls, mounts, edits, covers, chore, bad>>

(* The frame loads its scripts and the stage runs (runtime/engine-stage.ts hello, queued until the port comes). *)
PageStarts ==
    /\ page = "loading"
    /\ page' = "running"
    /\ UNCHANGED <<html, view, mounted, timer, restarts, hello, ready, pending, stalls, mounts, edits, covers, chore, bad>>

(* A request of the frame never finishes: no load event, no port, no hello. *)
PageStalls ==
    /\ page = "loading" /\ stalls > 0
    /\ page' = "stalled" /\ stalls' = stalls - 1
    /\ UNCHANGED <<html, view, mounted, timer, restarts, hello, ready, pending, mounts, edits, covers, chore, bad>>

(* A page that said hello stops: its process ended, or a load never finishes. It says nothing more. *)
PageDies ==
    /\ page = "running" /\ stalls > 0
    /\ page' = "dead" /\ stalls' = stalls - 1
    /\ UNCHANGED <<html, view, mounted, timer, restarts, hello, ready, pending, mounts, edits, covers, chore, bad>>

(* onMessage hello: load() asks for what is shown. *)
Hello ==
    /\ page = "running" /\ ~hello
    /\ hello' = TRUE /\ ready' = FALSE /\ pending' = TRUE
    /\ restarts' = IF ResetAtHello THEN 0 ELSE restarts
    /\ UNCHANGED <<html, view, mounted, page, timer, stalls, mounts, edits, covers, chore, bad>>

(* onMessage loaded for the newest seq: drawn, so the restart count goes back to 0. *)
Answer ==
    /\ page = "running" /\ hello /\ pending
    /\ pending' = FALSE /\ ready' = TRUE /\ restarts' = 0
    /\ UNCHANGED <<html, view, mounted, page, timer, hello, stalls, mounts, edits, covers, chore, bad>>

(* revision() changes: reload(). The same composition drawn already stays on screen while it loads again (refreshing);
   before, ready.set(false) covered it. *)
Edit ==
    /\ edits > 0
    /\ edits' = edits - 1 /\ ready' = (KeepFrame /\ ready) /\ pending' = TRUE
    /\ UNCHANGED <<html, view, mounted, page, timer, restarts, hello, stalls, mounts, covers, chore, bad>>

(* The hello timer fires: a silent page is started again (retry() sets stageHtml again, so the effect arms a new
   timer); otherwise the timer is spent. *)
TimerFires ==
    /\ ~Watch
    /\ timer
    \* with Grow, the wait has outgrown a page that does load: it starts before the timer fires
    /\ ~(Grow /\ restarts = 3 /\ mounted /\ ~hello /\ page \in {"loading", "running"})
    /\ IF mounted /\ ~hello /\ (~Cap \/ restarts < 2)
         THEN /\ restarts' = (IF restarts < 3 THEN restarts + 1 ELSE 3)
              /\ page' = IF view THEN "loading" ELSE page
              /\ timer' = TRUE
         ELSE /\ timer' = FALSE /\ UNCHANGED <<restarts, page>>
    /\ UNCHANGED <<html, view, mounted, hello, ready, pending, stalls, mounts, edits, covers, chore, bad>>

(* preview-stage.ts owed(): the page owes its hello, or the answer to the load handed to it. *)
Owes == mounted /\ html /\ (~hello \/ pending)

(* Silent too long: a page that stalled or stopped always is in the end; one that is only slow is while the wait is
   still short (with Grow, three restarts in a row outgrow it; with a ceiling, never). *)
TooQuiet ==
    \/ page \in {"stalled", "dead"}
    \/ page \in {"loading", "running"} /\ (~Grow \/ restarts < 3)

(* The watchdog (setInterval in preview-stage.ts): the page is started again (helloAt = 0, retry). *)
Watchdog ==
    /\ Watch /\ ~Native /\ Owes /\ TooQuiet
    /\ page' = (IF view THEN "loading" ELSE page) /\ hello' = FALSE /\ ready' = FALSE /\ pending' = TRUE
    /\ restarts' = (IF restarts < 3 THEN restarts + 1 ELSE 3)
    /\ UNCHANGED <<html, view, mounted, timer, stalls, mounts, edits, covers, chore, bad>>

(* background.ts work: a piece starts once the Studio is quiet. *)
ChoreStart ==
    /\ chore = "idle" /\ covers > 0
    /\ ~(Hold /\ Loading)
    /\ chore' = "running"
    /\ bad' = (bad \/ Loading)
    /\ UNCHANGED <<html, view, mounted, page, timer, restarts, hello, ready, pending, stalls, mounts, edits, covers>>

(* The cover's still is drawn. Its run takes no signal (library-cover.tsx ask), so it cannot be stopped part way. *)
ChoreEnd ==
    /\ chore = "running"
    /\ chore' = "idle" /\ covers' = covers - 1
    /\ UNCHANGED <<html, view, mounted, page, timer, restarts, hello, ready, pending, stalls, mounts, edits, bad>>

Next == Fetch \/ Mount \/ Unmount \/ PageStarts \/ PageStalls \/ PageDies \/ Hello \/ Answer \/ Edit \/ TimerFires \/ Watchdog
    \/ ChoreStart \/ ChoreEnd

Spec ==
    /\ Init /\ [][Next]_vars
    /\ WF_vars(Fetch) /\ WF_vars(Mount) /\ WF_vars(PageStarts) /\ WF_vars(Hello) /\ WF_vars(Answer)
    /\ WF_vars(TimerFires) /\ WF_vars(Watchdog) /\ WF_vars(ChoreStart) /\ WF_vars(ChoreEnd)

TypeOK ==
    /\ html \in BOOLEAN /\ view \in BOOLEAN /\ mounted \in BOOLEAN /\ timer \in BOOLEAN /\ hello \in BOOLEAN
    /\ ready \in BOOLEAN /\ pending \in BOOLEAN /\ bad \in BOOLEAN
    /\ page \in {"none", "loading", "stalled", "running", "dead"}
    /\ chore \in {"idle", "running"}
    /\ restarts \in 0..3

(* 2: no cover starts while the preview loads. *)
CoverWaits == ~bad

(* A stage that stalls nowhere is never started again, however long it takes: a desktop's (Native). *)
NeverCut == restarts = 0

(* 1: in the end the preview, while it is there, shows what it is asked to show. *)
EventuallyReady == <>[](view => ready /\ ~pending)

(* 3: every cover asked for is drawn in the end. *)
CoversDrawn == <>(covers = 0)
=============================================================================
