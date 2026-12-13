---------------------------- MODULE Feedback ----------------------------
\* One piece of feedback about one element, through any order of edits made in MOGA (delete, add, rename) and undo
\* (docs/decisions/feedback.md §4–§6, core/feedback-place.ts). An element is named by its path (an id) and has a kind;
\* `lin` is a ghost: which element it really is, so the model can tell the element the feedback was said about from
\* another one given the same id later. The switches turn off one part of the design each, to show what it guards.
EXTENDS Naturals, Sequences

CONSTANTS
    Ids,          \* the ids an element can have
    Kinds,        \* what an element can be (text, video)
    MaxLin,       \* how many elements are ever made
    MaxHist,      \* how many edits deep undo goes
    KindCheck,    \* a target names its kind; one of another kind at its path is not it (§6)
    CarryDelete,  \* deleting marks the feedback's target removed in the same change (§4)
    CarryRename,  \* renaming rewrites the feedback's path in the same change (§4)
    UndoNote      \* undo takes the feedback's rewrite back with the edit

None == [kind |-> "none", lin |-> 0]
First == CHOOSE i \in Ids : TRUE
FirstKind == CHOOSE k \in Kinds : TRUE

VARIABLES els, note, hist, made

vars == <<els, note, hist, made>>

Present(i) == els[i] # None
\* what the feedback is on now (core/feedback-place.ts thingOf)
Attached == Present(note.path) /\ (KindCheck => els[note.path].kind = note.kind)
Rebuilt == Attached /\ note.removed

TypeOK ==
    /\ els \in [Ids -> {None} \cup [kind : Kinds, lin : 1..MaxLin]]
    /\ note \in [path : Ids, kind : Kinds, removed : BOOLEAN]
    /\ made \in 1..MaxLin

Init ==
    /\ els = [i \in Ids |-> IF i = First THEN [kind |-> FirstKind, lin |-> 1] ELSE None]
    /\ note = [path |-> First, kind |-> FirstKind, removed |-> FALSE]
    /\ hist = <<>>
    /\ made = 1

Push == hist' = Append(hist, <<els, note>>)
CanEdit == Len(hist) < MaxHist

Delete(i) ==
    /\ CanEdit /\ Present(i)
    /\ els' = [els EXCEPT ![i] = None]
    /\ note' = IF CarryDelete /\ note.path = i THEN [note EXCEPT !.removed = TRUE] ELSE note
    /\ Push /\ UNCHANGED made

Add(i, k) ==
    /\ CanEdit /\ ~Present(i) /\ made < MaxLin
    /\ els' = [els EXCEPT ![i] = [kind |-> k, lin |-> made + 1]]
    /\ made' = made + 1
    /\ Push /\ UNCHANGED note

Rename(i, j) ==
    /\ CanEdit /\ Present(i) /\ ~Present(j)
    /\ els' = [els EXCEPT ![i] = None, ![j] = els[i]]
    /\ note' = IF CarryRename /\ note.path = i THEN [note EXCEPT !.path = j] ELSE note
    /\ Push /\ UNCHANGED made

Undo ==
    /\ Len(hist) > 0
    /\ els' = Head(SubSeq(hist, Len(hist), Len(hist)))[1]
    /\ note' = IF UndoNote THEN Head(SubSeq(hist, Len(hist), Len(hist)))[2] ELSE note
    /\ hist' = SubSeq(hist, 1, Len(hist) - 1)
    /\ UNCHANGED made

Next ==
    \/ \E i \in Ids : Delete(i)
    \/ \E i \in Ids, k \in Kinds : Add(i, k)
    \/ \E i, j \in Ids : i # j /\ Rename(i, j)
    \/ Undo

Spec == Init /\ [][Next]_vars

\* never on an element of another kind
SameKind == Attached => els[note.path].kind = note.kind
\* on another element than the one it was said about only when marked rebuilt
OtherMarked == Attached /\ els[note.path].lin # 1 => note.removed
\* the element it was said about is never shown as rebuilt
NoFalseRebuilt == Rebuilt => els[note.path].lin # 1
\* while the element it was said about is there, the feedback is on it
OnItsElement == (\E i \in Ids : els[i].lin = 1) => Attached /\ els[note.path].lin = 1
=============================================================================
