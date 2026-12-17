---------------------------- MODULE FolderImport ----------------------------
(***************************************************************************)
(* A folder (a 3D model with its textures) dropped into a message, a note  *)
(* or the library and copied under media/<name>/ (import_file,             *)
(* ops/registry/import-folder.ts importFolder). It is copied beside its    *)
(* place (media/<name>.part-<pid>/), then swapped in. A copy of another    *)
(* folder of that name replaces the one there only with replace. The      *)
(* process may stop anywhere; another drop may start again after it. The   *)
(* library lists media/ (ops/references.ts listMedia) and an upload takes  *)
(* what ops/cloud.ts leftOut lets through; chips and notes name the files *)
(* by id, kept by path (ops/media-ids.ts).                                 *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. The library and an upload never see half a copy (NoHalfCopySeen).   *)
(*  2. A file a chip names by id is there, or the chip says it is gone:    *)
(*     a replace stopped part way never leaves the ids naming a folder     *)
(*     that is not there (IdsResolve).                                     *)
(*                                                                         *)
(* Switches (TRUE: the fix; FALSE: PR 1782 as of 2026-12-17):              *)
(*   SkipPartDir   listMedia and leftOut skip a media/<name>.part-<pid>/   *)
(*                 folder, not only a file named so.                       *)
(*   SwapAside     replace moves the old folder aside, renames the copy    *)
(*                 in, then removes the old one, so a stop leaves one of   *)
(*                 the two whole at media/<name>.                          *)
(***************************************************************************)
EXTENDS Integers

CONSTANTS SkipPartDir, SwapAside, MaxFiles

VARIABLES
  place,   \* media/<name>: "none", "old" or "new", each whole
  aside,   \* media/<name>.old-<pid> (SwapAside): "none" or "old"
  part,    \* media/<name>.part-<pid>: how many of the new folder's files are copied (-1: no such folder)
  step,    \* the import running: "idle", "copy", "removed" (old gone, copy not in), "aside", "done"
  ids      \* the ids name a folder at media/<name> ("named") or none yet ("none")

vars == <<place, aside, part, step, ids>>

Init == /\ place = "old" /\ aside = "none" /\ part = -1 /\ step = "idle" /\ ids = "named"

\* a drop with replace of another folder of the same name
\* SwapAside: an import first puts back a folder an earlier one moved aside and did not finish swapping (Recover)
Start == /\ step = "idle" /\ (SwapAside => ~(place = "none" /\ aside # "none")) /\ part' = 0 /\ step' = "copy" /\ UNCHANGED <<place, aside, ids>>
Copy == /\ step = "copy" /\ part < MaxFiles /\ part' = part + 1 /\ UNCHANGED <<place, aside, step, ids>>

\* the copy whole: the old folder removed (the code), or moved aside (SwapAside)
Remove ==
  /\ step = "copy" /\ part = MaxFiles
  /\ IF SwapAside THEN /\ aside' = place /\ step' = "aside" ELSE /\ step' = "removed" /\ UNCHANGED aside
  /\ place' = "none"
  /\ UNCHANGED <<part, ids>>

Rename ==
  /\ step \in {"removed", "aside"}
  /\ place' = "new" /\ part' = -1 /\ step' = "done"
  /\ UNCHANGED <<aside, ids>>

Tidy == /\ step = "done" /\ aside' = "none" /\ step' = "idle" /\ UNCHANGED <<place, part, ids>>
         \* idOf for every file: the ids go on naming media/<name>

\* the process stops: whatever is on disk stays; the next start finds it (a .part of another pid is not its own)
Stop == /\ step # "idle" /\ step' = "idle" /\ UNCHANGED <<place, aside, part, ids>>

\* the next MOGA puts a folder moved aside back if nothing is at its place (SwapAside's recovery)
Recover == /\ SwapAside /\ step = "idle" /\ place = "none" /\ aside # "none" /\ place' = aside /\ aside' = "none"
           /\ UNCHANGED <<part, step, ids>>

Next == Start \/ Copy \/ Remove \/ Rename \/ Tidy \/ Stop \/ Recover
Spec == Init /\ [][Next]_vars /\ WF_vars(Recover)

\* listMedia walks into a .part-<pid> folder unless SkipPartDir; a half copy is part \in 0..MaxFiles-1
NoHalfCopySeen == (part \in 0..(MaxFiles - 1)) => SkipPartDir
\* with nothing running, what the ids name is there
IdsResolve == (step = "idle" /\ ids = "named") => (place # "none" \/ aside # "none")
=============================================================================
