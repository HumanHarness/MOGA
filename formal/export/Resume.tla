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
(* The composition's own files are copied when the export begins, so what  *)
(* can change under it is its media (`media`).                             *)
(*                                                                         *)
(* Code: engine/src/bin/moga-gpu.rs Segments::keep, ops/engine-draw.ts     *)
(* engineVideoOf, makeVideo, ops/export-inputs.ts goesOn.                 *)
(***************************************************************************)
EXTENDS Naturals, FiniteSets

CONSTANTS
    None,       \* no export, no film
    Frames,     \* frames in the film
    Edits,      \* times the media may change
    Cuts,       \* times the export may be cut off
    PartFirst,  \* TRUE: a part is flushed before the note that says it is made
    FilmFirst,  \* TRUE: the film is flushed before the parts it was joined from are removed
    Refuses     \* TRUE: an export whose media changed is not gone on with

VARIABLES
    media,      \* the media as it is now
    alive,      \* whether a process works on the export
    begun,      \* the media it began with, or None
    parts,      \* the parts a note says are made: [from, to, of, state]
    film,       \* None, or [of, state]
    cuts        \* times it was cut off

vars == <<media, alive, begun, parts, film, cuts>>

\* what a file is: on the disk, still in the system's cache, or emptied by a power cut
After(s) == IF s = "cached" THEN "empty" ELSE s
Has(f) == \E p \in parts : p.from <= f /\ f < p.to

Init ==
    /\ media = 0
    /\ alive = FALSE
    /\ begun = None
    /\ parts = {}
    /\ film = None
    /\ cuts = 0

Edit ==
    /\ ~alive /\ film = None /\ media < Edits
    /\ media' = media + 1
    /\ UNCHANGED <<alive, begun, parts, film, cuts>>

Begin ==
    /\ ~alive /\ film = None
    /\ begun = None
    /\ begun' = media
    /\ alive' = TRUE
    /\ UNCHANGED <<media, parts, film, cuts>>

GoOn ==
    /\ ~alive /\ film = None
    /\ begun # None
    /\ Refuses => begun = media
    /\ alive' = TRUE
    /\ UNCHANGED <<media, begun, parts, film, cuts>>

\* a person, told why it cannot go on, starts over
StartOver ==
    /\ ~alive /\ film = None
    /\ begun # None /\ begun # media
    /\ begun' = None
    /\ parts' = {}
    /\ UNCHANGED <<media, alive, film, cuts>>

\* the next part of a gap, of any length
Make ==
    /\ alive /\ film = None
    /\ \E a \in 0..(Frames - 1), b \in 1..Frames :
        /\ a < b
        /\ \A f \in a..(b - 1) : ~Has(f)
        /\ a = 0 \/ Has(a - 1)
        /\ parts' = parts \cup {[from |-> a, to |-> b, of |-> media, state |-> IF PartFirst THEN "disk" ELSE "cached"]}
    /\ UNCHANGED <<media, alive, begun, film, cuts>>

Join ==
    /\ alive /\ film = None
    /\ \A f \in 0..(Frames - 1) : Has(f)
    /\ film' = [of |-> {p.of : p \in parts},
                state |-> IF \E p \in parts : p.state = "empty" THEN "empty" ELSE IF FilmFirst THEN "disk" ELSE "cached"]
    /\ UNCHANGED <<media, alive, begun, parts, cuts>>

Remove ==
    /\ alive /\ film # None
    /\ parts' = {}
    /\ begun' = None
    /\ alive' = FALSE
    /\ UNCHANGED <<media, film, cuts>>

Kill ==
    /\ alive /\ cuts < Cuts
    /\ alive' = FALSE
    /\ cuts' = cuts + 1
    /\ UNCHANGED <<media, begun, parts, film>>

PowerCut ==
    /\ cuts < Cuts
    /\ alive' = FALSE
    /\ cuts' = cuts + 1
    /\ parts' = {[p EXCEPT !.state = After(@)] : p \in parts}
    /\ film' = IF film = None THEN None ELSE [film EXCEPT !.state = After(@)]
    /\ UNCHANGED <<media, begun>>

Work == Begin \/ GoOn \/ StartOver \/ Make \/ Join \/ Remove
Next == Work \/ Edit \/ Kill \/ PowerCut
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

Whole == film # None => film.state # "empty" /\ Cardinality(film.of) = 1
Ends == <>(film # None)
=============================================================================
