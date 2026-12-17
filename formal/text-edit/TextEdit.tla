------------------------------ MODULE TextEdit ------------------------------
(***************************************************************************)
(* A text edited where it is drawn (studio/features/text-edit.tsx, #1743): *)
(* a double click on a text in the composition in front opens a field on  *)
(* the frame; each key typed is held (held-tsx.ts, drawn on the stage);    *)
(* ⌘/Ctrl+Enter, a press on the frame or the field losing focus writes it  *)
(* once (finishTextEdit), Escape lets it go (cancelTextEdit). The write    *)
(* goes through editTsx, which edits the file open in front. Meanwhile the *)
(* person may bring another composition to the front (a tab, ⌘1…9, the     *)
(* palette): the frame and its TextEditor stay mounted, the field hides    *)
(* (it shows only over the file it was opened on) and so loses focus.      *)
(*                                                                         *)
(* Both compositions have a text with the same id (title), as a copy or a  *)
(* template's compositions do.                                             *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. Words typed are written only to the file they were typed in         *)
(*     (OwnFile).                                                          *)
(*  2. One field, one write at most (OneWrite).                            *)
(*  3. With no field open nothing is held on the stage (NothingHeld).      *)
(*                                                                         *)
(* Switch: ByPath (the fix) has the field let go, or write to its own      *)
(* file, when the file in front is no longer the one it was opened on.     *)
(***************************************************************************)
EXTENDS Naturals

CONSTANTS ByPath, MaxEdits

Files == {"A", "B"}

VARIABLES
  front,    \* the composition in front
  field,    \* the field: [open, path (where it was opened), typed, n (which field)]
  held,     \* a draft held on the stage: "none" or the file whose words it holds
  writes,   \* writes made: a set of <<field n, file written, file typed in>>
  n         \* fields opened so far

vars == <<front, field, held, writes, n>>

Closed == [open |-> FALSE, path |-> "A", typed |-> FALSE, k |-> 0]

Init == /\ front = "A" /\ field = Closed /\ held = "none" /\ writes = {} /\ n = 0

\* finishTextEdit: close, and write what was typed through editTsx, to the file in front
Finish ==
  /\ field.open
  /\ field' = Closed
  /\ held' = "none"
  /\ IF ~field.typed THEN UNCHANGED writes
     ELSE IF ByPath /\ field.path # front
          THEN UNCHANGED writes  \* let go: the file it was opened on is not in front (or: written to field.path)
          ELSE writes' = writes \cup {<<field.k, front, field.path>>}
  /\ UNCHANGED <<front, n>>

\* a double click on the text in front: the field before it, if any, finishes first (editTextAt)
Open == /\ n < MaxEdits /\ ~field.open
        /\ field' = [open |-> TRUE, path |-> front, typed |-> FALSE, k |-> n + 1] /\ n' = n + 1
        /\ UNCHANGED <<front, held, writes>>
Type == /\ field.open /\ (ByPath => field.path = front)
        /\ field' = [field EXCEPT !.typed = TRUE] /\ held' = field.path
        /\ UNCHANGED <<front, writes, n>>
Escape == /\ field.open /\ field' = Closed /\ held' = "none" /\ UNCHANGED <<front, writes, n>>

\* a press on the frame (grant) or ⌘/Ctrl+Enter
Press == Finish

\* another composition brought to the front: the field hides; whether nsh blurs a field that stops showing is left
\* open, so both: it blurs and onBlur finishes it with the new file in front, or it stays open, hidden, until the next
\* press on the frame (now the other composition's) finishes it
Switch == \E f \in Files \ {front}, blur \in BOOLEAN :
  /\ front' = f
  /\ IF field.open /\ blur
     THEN /\ field' = Closed /\ held' = "none"
          /\ IF ~field.typed \/ ByPath THEN UNCHANGED writes
             ELSE writes' = writes \cup {<<field.k, f, field.path>>}
     ELSE UNCHANGED <<field, held, writes>>
  /\ UNCHANGED n

Next == Open \/ Type \/ Escape \/ Press \/ Switch
Spec == Init /\ [][Next]_vars

OwnFile == \A w \in writes : w[2] = w[3]
OneWrite == \A w1, w2 \in writes : w1[1] = w2[1] => w1 = w2
NothingHeld == ~field.open => held = "none"
=============================================================================
