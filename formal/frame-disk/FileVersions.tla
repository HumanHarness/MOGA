---------------------------- MODULE FileVersions ----------------------------
(***************************************************************************)
(* A clip or picture replaced under its name (#2885): what the preview     *)
(* keeps of the frames that do not show it, and what names the ones that   *)
(* do. It stands for the loader, `Stage::take_loaded`, `Stage::edited` and *)
(* `Stage::restamp` of studio/ext/moga-native/src/stage.rs and for         *)
(* engine/src/changed.rs `Files`. A load answers twice: with what any      *)
(* frame may show, then with the composition and the versions of the files *)
(* it names. The session that opens it draws from the files it opened      *)
(* until the next one does.                                                *)
(*                                                                         *)
(*  PerFile      a frame is kept under the versions of the files it shows, *)
(*               not under those of every file                              *)
(*  WithSession  the versions are taken with the composition that opens    *)
(*               the files, not with the answer before it                  *)
(*  LateLeaves   the loader asked again (a page's folder hashed late)      *)
(*               leaves the versions as the last load had them             *)
(*                                                                         *)
(* Outside this model: a file replaced between the loader's look at it and *)
(* the session opening it, which the load after it draws again.            *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS Files, Frames, Versions, Changes, PerFile, WithSession, LateLeaves

\* A frame that shows both files, one that shows one, and one that shows none.
Shows == [f \in Frames |-> IF f = 1 THEN Files ELSE IF f = 2 THEN {CHOOSE x \in Files : TRUE} ELSE {}]

VARIABLES
  disk,     \* the version of each file
  known,    \* as the loader told them last
  answer,   \* the load's answers on their way: "none", "both" or "session" (the first one taken)
  opened,   \* what the session shown draws from
  told,     \* what the frames it draws are kept under
  kept,     \* the frames kept, each with its key and the versions in its picture
  changes

vars == <<disk, known, answer, opened, told, kept, changes>>

First == CHOOSE v \in Versions : \A w \in Versions : v <= w
All == [Files -> Versions]
Of(f, versions) == [x \in Shows[f] |-> versions[x]]
Key(f, versions) == IF PerFile THEN Of(f, versions) ELSE versions
Found(f) == \E k \in kept : k.f = f /\ k.key = Key(f, told)

Init ==
  /\ disk = [x \in Files |-> First] /\ known = disk /\ opened = disk /\ told = disk
  /\ answer = "none" /\ kept = {} /\ changes = 0

\* Another version, or one from before put back.
Replace(x, v) ==
  /\ changes < Changes /\ v # disk[x]
  /\ changes' = changes + 1 /\ disk' = [disk EXCEPT ![x] = v]
  /\ UNCHANGED <<known, answer, opened, told, kept>>

\* A load whose files stand as they did opens nothing.
Load ==
  /\ answer = "none" /\ disk # known
  /\ known' = disk /\ answer' = "both"
  /\ UNCHANGED <<disk, opened, told, kept, changes>>

TakeFirst ==
  /\ answer = "both" /\ answer' = "session"
  /\ told' = IF WithSession THEN told ELSE known
  /\ UNCHANGED <<disk, known, opened, kept, changes>>

TakeSession ==
  /\ answer = "session" /\ answer' = "none"
  /\ opened' = known /\ told' = known
  /\ UNCHANGED <<disk, known, kept, changes>>

Late ==
  /\ ~LateLeaves /\ answer = "none" /\ known' = disk /\ told' = disk
  /\ UNCHANGED <<disk, answer, opened, kept, changes>>

Draw(f) ==
  /\ ~Found(f)
  /\ kept' = kept \cup {[f |-> f, key |-> Key(f, told), shows |-> Of(f, opened)]}
  /\ UNCHANGED <<disk, known, answer, opened, told, changes>>

Next ==
  \/ \E x \in Files, v \in Versions : Replace(x, v)
  \/ Load \/ TakeFirst \/ TakeSession \/ Late
  \/ \E f \in Frames : Draw(f)

Spec == Init /\ [][Next]_vars /\ WF_vars(Load) /\ WF_vars(TakeFirst) /\ WF_vars(TakeSession)

\* A kept frame shows the versions its key says.
KeptIsNamed == \A k \in kept : \A x \in Shows[k.f] : k.shows[x] = k.key[x]
\* A frame that shows no file replaced is found again.
KeepsOthers == [][\A f \in Frames : (Found(f) /\ Of(f, told') = Of(f, told)) => Found(f)']_vars
\* The preview comes to draw from the files as they are.
Settles == <>[](opened = disk /\ told = disk)
=============================================================================
