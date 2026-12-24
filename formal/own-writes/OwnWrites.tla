------------------------------ MODULE OwnWrites ------------------------------
(***************************************************************************)
(* One Studio window's edits, undos and redos in line (#2445, #2490).      *)
(*                                                                         *)
(* A person edits, undoes and removes a sound's effect faster than the     *)
(* server answers, opens another project meanwhile, and closes the window. *)
(* Another device writes to the same composition.                          *)
(*                                                                         *)
(* The promises:                                                           *)
(*  1. What a window says of an undo is about the project it shows         *)
(*     (SaidHere).                                                         *)
(*  2. A window that closes as saved lost no edit, undo or redo it was     *)
(*     asked for (ClosedHonest). One with no step to undo lost nothing.    *)
(*  3. An edit is refused as someone else's change only when someone else  *)
(*     or an undo changed the composition since the rows were read         *)
(*     (RefusedByOthers).                                                  *)
(*  4. The server gets them in the order they were made (InOrder).         *)
(*                                                                         *)
(* Code: studio/features/own-writes.ts (writeOnRows, stepHistory, inOrder, *)
(* keepWindow), studio/features/undo-step.ts (step), scope.ts              *)
(* (retainForSave, finishSaves), studio/features/sound-menu.ts             *)
(* (effectEntries), ops/history.ts (othersSince).                          *)
(***************************************************************************)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
    Asks,          \* how many edits, removals and undos the person makes
    Others,        \* how many times another device writes
    CheckTold,     \* TRUE: the project is checked again once the rows were read after an undo
    OnlyNothing,   \* TRUE: only an undo with nothing to undo counts as saved when it is refused
    RemoveInLine,  \* TRUE: removing a sound's effect goes through the line
    Line           \* TRUE: one waits for those before it

Projects == {1, 2}
Kinds == {"edit", "remove", "undo"}

VARIABLES
    shown,     \* the project the window shows
    line,      \* what was asked and not answered, oldest first: [n, kind, at, waits]
    asked,     \* how many were asked
    log,       \* the first project's commits since the rows were read: "own" named, "stray" own but not named, "undo",
               \* "other"
    took,      \* the numbers of those the server took, in the order it took them
    reading,   \* undos answered whose rows are being read again: the projects they were made in
    said,      \* what the window said: <<project it is about, project shown>>
    refused,   \* an edit was refused though nobody else wrote and nothing was undone
    lost,      \* one asked for before the close failed, not for want of a step
    closing,   \* "open", "asked" (the window is to close), "saved", "failed"
    others

vars == <<shown, line, asked, log, took, reading, said, refused, lost, closing, others>>

Init ==
    /\ shown = 1 /\ line = <<>> /\ asked = 0 /\ log = <<>> /\ took = <<>>
    /\ reading = {} /\ said = {} /\ refused = FALSE /\ lost = FALSE
    /\ closing = "open" /\ others = Others

InLine(k) == k # "remove" \/ RemoveInLine
(* The person asks: sent at once when nothing in line is on its way, else it waits, and the window is kept for it. *)
Ask(k) ==
    /\ closing = "open" /\ asked < Asks /\ shown = 1
    /\ asked' = asked + 1
    /\ line' = Append(line, [n |-> asked + 1, kind |-> k, at |-> shown,
                             waits |-> InLine(k) /\ \E j \in DOMAIN line : InLine(line[j].kind)])
    /\ UNCHANGED <<shown, log, took, reading, said, refused, lost, closing, others>>

Without(j) == [i \in 1..(Len(line) - 1) |-> IF i < j THEN line[i] ELSE line[i + 1]]
(* What the server may take next: the first in line, and anything sent outside it. Without the line, any. *)
Ready(j) == \/ ~Line \/ ~InLine(line[j].kind)
            \/ \A i \in 1..(j - 1) : ~InLine(line[i].kind)

Has(who) == \E i \in DOMAIN log : log[i] = who
Count(S) == Cardinality({i \in DOMAIN log : log[i] \in S})
CanUndo == Count({"own", "stray", "other"}) > Count({"undo"})
Clean == ~Has("other") /\ ~Has("stray") /\ ~Has("undo")

(* The server answers one. An undo is a commit of its own, or has no step; an edit names the window's commits of the
   line as its own and is refused when any other is there (an undo is one: it changed what the edit was worked out on). Either may fail: a full disk, a cut connection. *)
Answer(j) ==
    LET a == line[j]
        kept == a.waits /\ closing = "asked"
        gone(real) == /\ lost' = (lost \/ (real /\ kept))
                      /\ closing' = IF kept /\ real /\ (OnlyNothing \/ a.kind # "undo") THEN "failed" ELSE closing
    IN /\ Ready(j)
       /\ line' = Without(j)
       /\ took' = Append(took, a.n)
       /\ \/ /\ gone(TRUE) /\ UNCHANGED <<log, reading, refused>>          \* it fails
          \/ /\ a.kind = "undo" /\ ~CanUndo                                  \* nothing to undo
             /\ gone(FALSE) /\ UNCHANGED <<log, reading, refused>>
          \/ /\ a.kind = "undo" /\ CanUndo
             /\ log' = Append(log, "undo")
             /\ reading' = IF a.at = shown /\ closing = "open" THEN reading \cup {a.at} ELSE reading
             /\ gone(FALSE) /\ UNCHANGED refused
          \/ /\ a.kind = "edit" /\ ~Clean
             /\ refused' = (refused \/ (~Has("other") /\ ~Has("undo")))
             /\ gone(TRUE) /\ UNCHANGED <<log, reading>>
          \/ /\ a.kind = "edit" /\ Clean
             /\ log' = Append(log, "own")
             /\ gone(FALSE) /\ UNCHANGED <<reading, refused>>
          \/ /\ a.kind = "remove"
             /\ log' = Append(log, IF RemoveInLine THEN "own" ELSE "stray")
             /\ gone(FALSE) /\ UNCHANGED <<reading, refused>>
       /\ UNCHANGED <<shown, asked, said, others>>

(* The rows are read again after an undo, and the window says what was undone. *)
Say(p) ==
    /\ p \in reading /\ closing = "open"
    /\ reading' = reading \ {p}
    /\ said' = IF CheckTold /\ shown # p THEN said ELSE said \cup {<<p, shown>>}
    /\ UNCHANGED <<shown, line, asked, log, took, refused, lost, closing, others>>

Switch ==
    /\ closing = "open" /\ shown = 1 /\ shown' = 2
    /\ UNCHANGED <<line, asked, log, took, reading, said, refused, lost, closing, others>>

Other ==
    /\ others > 0 /\ others' = others - 1 /\ log' = Append(log, "other")
    /\ UNCHANGED <<shown, line, asked, took, reading, said, refused, lost, closing>>

Close ==
    /\ closing = "open" /\ closing' = "asked"
    /\ UNCHANGED <<shown, line, asked, log, took, reading, said, refused, lost, others>>
(* It closes once none it was kept for is left. *)
Closed ==
    /\ closing = "asked" /\ ~\E j \in DOMAIN line : line[j].waits
    /\ closing' = "saved"
    /\ UNCHANGED <<shown, line, asked, log, took, reading, said, refused, lost, others>>

Next ==
    \/ \E k \in Kinds : Ask(k)
    \/ \E j \in DOMAIN line : Answer(j)
    \/ \E p \in Projects : Say(p)
    \/ Switch \/ Other \/ Close \/ Closed

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

SaidHere == \A s \in said : s[1] = s[2]
ClosedHonest == closing = "saved" => ~lost
RefusedByOthers == ~refused
(* a removal sent outside the line may overtake, so this is of the line *)
InOrder == \A i, j \in DOMAIN took : i < j => took[i] < took[j]
Closes == (closing = "asked") ~> (closing \in {"saved", "failed"})
=============================================================================
