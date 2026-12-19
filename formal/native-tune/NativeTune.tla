---------------------------- MODULE NativeTune ----------------------------
(***************************************************************************)
(* A value tuned under the hand, as the desktop's native stage draws it.  *)
(*                                                                         *)
(* The Studio tunes a value while it is held (preview-stage.ts tune, the   *)
(* held value of formal/held) and lets it go two ways: at once, with a     *)
(* `tune` of nothing (untuneNow), or, once the write is in, silently: the  *)
(* next load carries no tune (tuneForLoad). The native stage               *)
(* (studio/ext/moga-native/src/stage.rs) sets a tune in place in what it   *)
(* draws (`here`, tune_here), and sets it again in each load it draws, so  *)
(* a tune taken while that load was compiled is not lost.                  *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. While the Studio tunes a value, the stage draws it (DrawsTune).     *)
(*  2. Once nothing is tuned and the last load asked is drawn, the stage   *)
(*     draws what that load says (DrawsLoad): a write undone, or a value  *)
(*     keyed afterwards, shows.                                            *)
(*  3. Once the hand and the document stop, the stage draws the document  *)
(*     (Settles).                                                          *)
(*                                                                         *)
(* Keep = TRUE is the stage before the fix: every load drawn had `here`    *)
(* set in it again, also one from before the load was asked, which the     *)
(* load had carried or which the Studio had let go: after a drag, an undo  *)
(* or a new keyframe never showed. Retune = FALSE leaves a tune let go     *)
(* while a load carrying it was compiled drawn for good.                   *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS
    Steps,   \* how many changes the hand and the document make, in a whole run
    Keep,    \* TRUE: a load drawn sets every tune held in place again (before the fix)
    Retune   \* TRUE: a tune taken since a load was asked that the load cannot hold is asked of the loader

None == 0

VARIABLES
    over,     \* the Studio's tune (None: none)
    ends,     \* the tune's write is in: the next load carries no tune and lets it go (untune(written))
    doc,      \* the document's value
    pending,  \* the load asked and not yet drawn: <<value, tune it carries>>, or <<>> when none is
    loaded,   \* the value the drawn load says
    baked,    \* the tune the drawn load was compiled with (None: none)
    here,     \* the tune set in place in what is drawn (None: none)
    tunes,    \* tunes the stage has taken (`tune` messages)
    atLoad,   \* `tunes` when the last load was asked (load_tunes)
    clock, steps

vars == <<over, ends, doc, pending, loaded, baked, here, tunes, atLoad, clock, steps>>

Drawn == IF here # None THEN here ELSE IF baked # None THEN baked ELSE loaded

Init ==
    /\ over = None /\ ends = FALSE /\ doc = 1 /\ pending = <<>> /\ loaded = 1 /\ baked = None /\ here = None
    /\ tunes = 0 /\ atLoad = 0 /\ clock = 1 /\ steps = Steps

(* The hand drags the value: tuned, and the stage sets it in place at once (tune_here). *)
Tune ==
    /\ steps > 0 /\ steps' = steps - 1 /\ clock' = clock + 1
    /\ over' = clock + 1 /\ ends' = FALSE
    /\ here' = clock + 1 /\ tunes' = tunes + 1
    /\ UNCHANGED <<doc, pending, loaded, baked, atLoad>>

(* The hand lets go and the write is in: the document has the value, and the next load lets the tune go. *)
Write ==
    /\ over # None /\ ~ends
    /\ doc' = over /\ ends' = TRUE
    /\ UNCHANGED <<over, pending, loaded, baked, here, tunes, atLoad, clock, steps>>

(* The tune let go at once (Escape, untuneNow): a `tune` of nothing, which takes it off what is drawn: set in place,
   taken off there; on a load compiled with a tune, asked of the loader, which compiles the source without it (tune_here
   false; modelled as answered at once). *)
Untune ==
    /\ over # None
    /\ over' = None /\ ends' = FALSE
    /\ here' = None /\ baked' = None /\ tunes' = tunes + 1
    /\ UNCHANGED <<doc, pending, loaded, atLoad, clock, steps>>

(* The document changes under the stage: an undo, another device, a keyframe added. *)
Change ==
    /\ steps > 0 /\ steps' = steps - 1 /\ clock' = clock + 1
    /\ doc' = clock + 1
    /\ UNCHANGED <<over, ends, pending, loaded, baked, here, tunes, atLoad>>

(* The Studio asks the stage to load the document (a newer ask replaces one not yet drawn). It carries the tune, or
   none once its write is in, when the tune is let go with it (tuneForLoad). *)
Ask ==
    /\ (pending = <<>> => (loaded # doc \/ ends))
    /\ over' = (IF ends THEN None ELSE over) /\ ends' = FALSE
    /\ pending' = <<doc, IF ends THEN None ELSE over>>
    /\ atLoad' = tunes
    /\ UNCHANGED <<doc, loaded, baked, here, tunes, clock, steps>>

(* The load is drawn. A tune taken since it was asked is the stage's to draw on it: set in place (here), or, let go
   meanwhile on a load compiled with the tune it carried, asked of the loader, which compiles the source without it
   (modelled as answered at once: the loader's answers come in the order asked). One from before is the load's own
   business: it carried it, or the Studio let it go with it (Keep: set again whatever). *)
Draw ==
    /\ pending # <<>>
    /\ LET since == tunes > atLoad
       IN /\ loaded' = pending[1] /\ pending' = <<>>
          /\ here' = IF Keep THEN here ELSE IF since THEN over ELSE None
          /\ baked' = IF Retune /\ since /\ over = None THEN None ELSE pending[2]
    /\ UNCHANGED <<over, ends, doc, tunes, atLoad, clock, steps>>

Next == Tune \/ Write \/ Untune \/ Change \/ Ask \/ Draw

Spec == Init /\ [][Next]_vars /\ WF_vars(Write) /\ WF_vars(Ask) /\ WF_vars(Draw)

TypeOK == over \in Nat /\ here \in Nat /\ baked \in Nat /\ ends \in BOOLEAN /\ tunes \in Nat

DrawsTune == over # None => Drawn = over

DrawsLoad == (over = None /\ pending = <<>>) => Drawn = (IF baked # None THEN baked ELSE loaded)

Settles == <>[](over = None /\ pending = <<>> /\ Drawn = doc)
=============================================================================
