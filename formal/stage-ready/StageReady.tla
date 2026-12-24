---------------------------- MODULE StageReady ----------------------------
(***************************************************************************)
(* The native preview while the renderer that draws it is still being     *)
(* made (studio/ext/moga-native/src/stage.rs `render`, `Ahead`;           *)
(* engine/src/gpu.rs `Making`).                                           *)
(*                                                                         *)
(* On D3D12 the renderer is made on a thread of its own. Meanwhile films  *)
(* are loaded, switched and let go of, and the Studio asks about them.    *)
(* What the stage would tell the Studio is held until the film is drawn:  *)
(* `loaded` takes the loading cover off. The view is drawn only when      *)
(* woken: by a prop, by the loader, or by the thread once it is done.     *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The cover comes off only over a drawn film (CoverHonest).          *)
(*  2. A film let go of is never told as loaded (NoGhost).                *)
(*  3. The Studio is told, of the last film asked for, that it is loaded  *)
(*     or that it cannot be drawn (Settles).                              *)
(*  4. An ask the stage has taken is told its answer, once (Answered,     *)
(*     AnsweredOnce).                                                     *)
(*                                                                         *)
(* A load is modelled as compiled, or superseded, by one step. A film of  *)
(* another project lets go of the one shown first (another = TRUE).       *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Loads,       \* how many films are asked for, in a whole run
    Asks,        \* how many asks the Studio makes
    Hold,        \* TRUE: nothing is told before the renderer is there
    KeepAnswers, \* TRUE: letting go of a film keeps the answers held
    DropLoaded,  \* TRUE: letting go of a film drops the `loaded` held
    SendFirst    \* TRUE: the thread hands the renderer over, then wakes the view

None == 0

VARIABLES
    asked,    \* the last film asked for (None: unloaded)
    n,        \* films asked for so far
    gone,     \* films let go of
    shown,    \* the film compiled and shown (None: none)
    thread,   \* "making", then "sent"/"woke" halfway, then "done"
    gpu,      \* "none", "made", "refused": what the stage has taken from the thread
    held,     \* what is held: <<kind, number>>
    told,     \* what the Studio was told, in order
    drawn,    \* the film in the view (None: clear)
    cover,    \* the Studio's loading cover
    todo,     \* asks not yet taken
    taken,    \* asks answered by the stage, told or held
    woken     \* a frame is due

vars == <<asked, n, gone, shown, thread, gpu, held, told, drawn, cover, todo, taken, woken>>

Init ==
    /\ asked = None /\ n = 0 /\ gone = {} /\ shown = None /\ thread = "making" /\ gpu = "none" /\ held = <<>>
    /\ told = <<>> /\ drawn = None /\ cover = FALSE /\ todo = {} /\ taken = {} /\ woken = FALSE

Kept(kinds) == SelectSeq(held, LAMBDA e: e[1] \in kinds)

(* What stays held when a film is let go of (release_frames). *)
Released ==
    Kept((IF KeepAnswers THEN {"answer"} ELSE {}) \cup (IF DropLoaded THEN {} ELSE {"loaded"}))

Load(another) ==
    /\ n < Loads
    /\ n' = n + 1 /\ asked' = n + 1 /\ cover' = TRUE /\ woken' = TRUE
    /\ IF another
         THEN /\ gone' = gone \cup 1..n /\ shown' = None /\ held' = Released /\ drawn' = None
         ELSE UNCHANGED <<gone, shown, held, drawn>>
    /\ UNCHANGED <<thread, gpu, told, todo, taken>>

Unload ==
    /\ asked # None
    /\ asked' = None /\ gone' = gone \cup 1..n /\ shown' = None /\ held' = Released /\ drawn' = None
    /\ cover' = FALSE /\ woken' = TRUE
    /\ UNCHANGED <<n, thread, gpu, told, todo, taken>>

(* The loader's answer for the last film asked for; an older one's is dropped. Told with the next frame. *)
Compile ==
    /\ asked # None /\ shown # asked
    /\ shown' = asked /\ held' = Append(held, <<"loaded", asked>>) /\ woken' = TRUE
    /\ UNCHANGED <<asked, n, gone, thread, gpu, told, drawn, cover, todo, taken>>

Ask ==
    /\ Cardinality(todo \cup taken) < Asks
    /\ todo' = todo \cup {Cardinality(todo \cup taken) + 1} /\ woken' = TRUE
    /\ UNCHANGED <<asked, n, gone, shown, thread, gpu, held, told, drawn, cover, taken>>

(* The thread hands over what it made and wakes the view, in one order or the other. *)
Thread ==
    \/ /\ thread = "making" /\ thread' = (IF SendFirst THEN "sent" ELSE "woke")
       /\ woken' = (IF SendFirst THEN woken ELSE TRUE)
    \/ /\ thread \in {"sent", "woke"} /\ thread' = "done"
       /\ woken' = (IF thread = "sent" THEN TRUE ELSE woken)
MakeStep == Thread /\ UNCHANGED <<asked, n, gone, shown, gpu, held, told, drawn, cover, todo, taken>>

Answers == IF shown = None THEN {} ELSE todo
SeqOf(S) == CHOOSE s \in [1..Cardinality(S) -> S] : \A i, j \in 1..Cardinality(S) : i < j => s[i] < s[j]
Pairs(S) == [i \in 1..Cardinality(S) |-> <<"answer", SeqOf(S)[i]>>]

Lifts(es) == \E i \in 1..Len(es) : es[i] = <<"loaded", asked>> \/ es[i][1] = "error"

(* A frame of the view. *)
Render ==
    /\ woken /\ woken' = FALSE
    /\ taken' = taken \cup Answers /\ todo' = todo \ Answers
    /\ LET es == held \o Pairs(Answers)
           ready == gpu # "none" \/ thread \in {"sent", "done"}
       IN IF ~ready
            THEN /\ gpu' = gpu /\ drawn' = None
                 /\ IF Hold THEN /\ held' = es /\ UNCHANGED <<told, cover>>
                            ELSE /\ held' = <<>> /\ told' = told \o es /\ cover' = (cover /\ ~Lifts(es))
            ELSE \E g \in (IF gpu = "none" THEN {"made", "refused"} ELSE {gpu}) :
                 LET says == IF g = "made" \/ Kept({"loaded"}) = <<>>
                               THEN IF g = "refused" /\ gpu = "none" THEN Append(es, <<"error", asked>>) ELSE es
                               ELSE Append(SelectSeq(es, LAMBDA e: e[1] # "loaded"), <<"error", asked>>)
                 IN /\ gpu' = g /\ held' = <<>> /\ told' = told \o says
                    /\ drawn' = (IF g = "made" THEN shown ELSE None)
                    /\ cover' = (cover /\ ~Lifts(says))
    /\ UNCHANGED <<asked, n, gone, shown, thread>>

Next == Load(TRUE) \/ Load(FALSE) \/ Unload \/ Compile \/ Ask \/ MakeStep \/ Render

Spec == Init /\ [][Next]_vars /\ WF_vars(Compile) /\ WF_vars(MakeStep) /\ WF_vars(Render)

(* The cover off a film asked for: it is in the view, or the Studio says why not. *)
CoverHonest == (asked # None /\ ~cover) => (drawn # None \/ gpu = "refused")

NoGhost == [][\A i \in (Len(told) + 1)..Len(told') : told'[i][1] = "loaded" => told'[i][2] \notin gone]_vars

AnsweredOnce == \A i, j \in 1..Len(told) : (i # j /\ told[i][1] = "answer") => told[i] # told[j]

Settles == <>[](asked # None => ~cover)

Answered == \A a \in 1..Asks : (a \in taken) ~> (\E i \in 1..Len(told) : told[i] = <<"answer", a>>)
=============================================================================
