------------------------------ MODULE Resume ------------------------------
(***************************************************************************)
(* An export kept in parts, cut off any number of times by a kill or a     *)
(* power cut, and gone on with (ops/export-run.ts).                        *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The film that comes out is of one set of sources and holds nothing  *)
(*     a power cut emptied (Whole), whatever cut it off, and whenever.     *)
(*  2. Once nothing cuts it off any more, it comes out (Ends).             *)
(*                                                                         *)
(* A file written and not flushed is lost in a power cut, though its name  *)
(* and its size may be there: a kill loses nothing that was written.       *)
(* The composition's own files, and what the project says its media was     *)
(* recorded in, are copied when the export begins (`said`): they can change *)
(* at any time, also while it is drawn. Its media (`media`) is not copied. *)
(*                                                                         *)
(* Code: engine/src/bin/moga-gpu.rs Segments::keep, ops/engine-draw.ts     *)
(* engineVideoOf, makeVideo, ops/export-inputs.ts goesOn. In the tab       *)
(* web/src/engine-draw.ts engineVideo keeps its parts in the same order:   *)
(* a file is flushed and moved into its place (writeInStorage) before the  *)
(* note that names it is written.                                          *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    None,       \* no export, no film
    Frames,     \* frames in the film
    Edits,      \* times the media may change
    Cuts,       \* times the export may be cut off
    PartFirst,  \* TRUE: a part is flushed before the note that says it is made
    FilmFirst,  \* TRUE: the film is flushed before the parts it was joined from are removed
    Refuses,    \* TRUE: an export whose media changed is not gone on with
    Copies      \* TRUE: every frame is drawn with the settings the export began with

VARIABLES
    media,      \* the media as it is now
    said,       \* the sources and settings as they are now
    alive,      \* whether a process works on the export
    begun,      \* the media and settings it began with, or None
    parts,      \* the parts a note says are made: [from, to, of, state]
    film,       \* None, or [of, state]
    cuts        \* times it was cut off

vars == <<media, said, alive, begun, parts, film, cuts>>

\* what a file is: on the disk, still in the system's cache, or emptied by a power cut
After(s) == IF s = "cached" THEN "empty" ELSE s
Has(f) == \E p \in parts : p.from <= f /\ f < p.to

Init ==
    /\ media = 0
    /\ said = 0
    /\ alive = FALSE
    /\ begun = None
    /\ parts = {}
    /\ film = None
    /\ cuts = 0

Edit ==
    /\ ~alive /\ film = None /\ media < Edits
    /\ media' = media + 1
    /\ UNCHANGED <<said, alive, begun, parts, film, cuts>>

Say ==
    /\ film = None /\ said < Edits
    /\ said' = said + 1
    /\ UNCHANGED <<media, alive, begun, parts, film, cuts>>

Begin ==
    /\ ~alive /\ film = None
    /\ begun = None
    /\ begun' = [media |-> media, said |-> said]
    /\ alive' = TRUE
    /\ UNCHANGED <<media, said, parts, film, cuts>>

GoOn ==
    /\ ~alive /\ film = None
    /\ begun # None
    /\ Refuses => begun.media = media
    /\ alive' = TRUE
    /\ UNCHANGED <<media, said, begun, parts, film, cuts>>

\* a person, told that it cannot go on or that it would go on as it was, starts over
StartOver ==
    /\ ~alive /\ film = None
    /\ begun # None /\ begun # [media |-> media, said |-> said]
    /\ begun' = None
    /\ parts' = {}
    /\ UNCHANGED <<media, said, alive, film, cuts>>

\* the next part of a gap, of any length
Make ==
    /\ alive /\ film = None
    /\ \E a \in 0..(Frames - 1), b \in 1..Frames :
        /\ a < b
        /\ \A f \in a..(b - 1) : ~Has(f)
        /\ a = 0 \/ Has(a - 1)
        /\ parts' = parts \cup {[from |-> a, to |-> b, of |-> [media |-> media, said |-> IF Copies THEN begun.said ELSE said],
                                 state |-> IF PartFirst THEN "disk" ELSE "cached"]}
    /\ UNCHANGED <<media, said, alive, begun, film, cuts>>

Join ==
    /\ alive /\ film = None
    /\ \A f \in 0..(Frames - 1) : Has(f)
    /\ film' = [of |-> {p.of : p \in parts},
                state |-> IF \E p \in parts : p.state = "empty" THEN "empty" ELSE IF FilmFirst THEN "disk" ELSE "cached"]
    /\ UNCHANGED <<media, said, alive, begun, parts, cuts>>

Remove ==
    /\ alive /\ film # None
    /\ parts' = {}
    /\ begun' = None
    /\ alive' = FALSE
    /\ UNCHANGED <<media, said, film, cuts>>

Kill ==
    /\ alive /\ cuts < Cuts
    /\ alive' = FALSE
    /\ cuts' = cuts + 1
    /\ UNCHANGED <<media, said, begun, parts, film>>

PowerCut ==
    /\ cuts < Cuts
    /\ alive' = FALSE
    /\ cuts' = cuts + 1
    /\ parts' = {[p EXCEPT !.state = After(@)] : p \in parts}
    /\ film' = IF film = None THEN None ELSE [film EXCEPT !.state = After(@)]
    /\ UNCHANGED <<media, said, begun>>

Work == Begin \/ GoOn \/ StartOver \/ Make \/ Join \/ Remove
Next == Work \/ Edit \/ Say \/ Kill \/ PowerCut
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

Whole == film # None => film.state # "empty" /\ Cardinality(film.of) = 1
Ends == <>(film # None)
=============================================================================
